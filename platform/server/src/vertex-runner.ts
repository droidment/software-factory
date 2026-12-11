import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GoogleGenAI, type Content, type Part } from '@google/genai';
import type { ServerConfig } from './config.js';
import type { FactoryCoreModule } from './core-bridge.js';
import { calculateDetailedCost } from './pricing.js';
import { getGreenfieldAgentOverlay } from './recipes/greenfield/prompts.js';
import { getSapUi5AgentOverlay } from './recipes/sapui5-to-rust/prompts.js';
import type { JobLaunchOptions } from './recipes/types.js';
import { AGENT_TOOL_DECLARATIONS, executeAgentTool } from './tools.js';

export interface ParsedAgentResult {
  raw: string;
  bare?: string;
  fields: Record<string, string>;
}

export function parseResultLine(text: string): ParsedAgentResult | null {
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    const m = line.match(/^RESULT:\s*(.+)$/);
    if (!m) continue;
    const payload = m[1].trim();
    const fields: Record<string, string> = {};
    const kvRegex = /([a-zA-Z_][\w-]*)=(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|(\S+))/g;
    let match: RegExpExecArray | null;
    let foundKv = false;
    while ((match = kvRegex.exec(payload)) !== null) {
      foundKv = true;
      const val = (match[2] ?? match[3] ?? match[4] ?? '').replace(/\\"/g, '"');
      fields[match[1]] = val;
    }
    return {
      raw: line,
      bare: !foundKv ? payload.split(/\s+/)[0] : undefined,
      fields,
    };
  }
  return null;
}

export function stripAgentFrontmatter(md: string): string {
  const normalized = md.replace(/\r\n/g, '\n');
  const m = normalized.match(/^---\n[\s\S]*?\n---\n([\s\S]*)$/);
  return (m ? m[1] : normalized).trim();
}

export interface AgentEventEmitter {
  (event: {
    type:
      | 'agent:start'
      | 'agent:thought'
      | 'tool:call'
      | 'tool:result'
      | 'terminal:chunk'
      | 'usage:live'
      | 'agent:done'
      | 'agent:error';
    stage: string;
    agent: string;
    model?: string;
    location?: string;
    message?: string;
    toolName?: string;
    toolArgs?: Record<string, unknown>;
    output?: string;
    tokens?: number;
    promptTokens?: number;
    outputTokens?: number;
    cachedTokens?: number;
    estimatedCostUsd?: number;
    durationMs?: number;
  }): void;
}

export interface RunAgentParams {
  config: ServerConfig;
  core: FactoryCoreModule;
  agentName: string;
  stageLabel: string;
  model: string;
  jobId: string;
  jobDir: string;
  worktree: string;
  repoDir: string;
  round: number;
  specRound: number;
  reviewRange?: string | null;
  launchOptions: JobLaunchOptions;
  onEvent: AgentEventEmitter;
  signal?: AbortSignal;
}

export interface RunAgentOutput {
  text: string;
  result: ParsedAgentResult | null;
  tokens: number;
  promptTokens: number;
  outputTokens: number;
  cachedTokens: number;
  estimatedCostUsd: number;
  durationMs: number;
}

export function expectedArtifactFile(
  agentName: string,
  round: number,
  specRound: number,
): string | null {
  if (agentName === 'factory-intake') return 'intake.md';
  if (agentName === 'factory-decompose') return 'tickets.json';
  if (agentName === 'factory-design') return 'design.md';
  if (agentName === 'factory-spec') return 'spec.md';
  if (agentName === 'factory-grill') return `grill-${specRound}.md`;
  if (agentName === 'factory-builder') return `build-${round}.md`;
  if (agentName === 'factory-approver') return 'decision.md';
  if (agentName.startsWith('factory-reviewer-')) {
    const reviewer = agentName.slice('factory-reviewer-'.length);
    return `review-${round}-${reviewer}.md`;
  }
  return null;
}

function formatErrorWithCause(err: unknown): string {
  const e = err as { message?: string; cause?: { code?: string; message?: string } };
  const base = e?.message || String(err);
  const cause = e?.cause ? ` (${e.cause.code || e.cause.message || String(e.cause)})` : '';
  return `${base}${cause}`;
}

function isTransientVertexError(err: unknown): boolean {
  const msg = formatErrorWithCause(err);
  return /fetch failed|ECONNRESET|ETIMEDOUT|EAI_AGAIN|HEADERS_TIMEOUT|UND_ERR|socket|network|429|500|502|503|504|RESOURCE_EXHAUSTED|UNAVAILABLE/i.test(
    msg,
  );
}

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolvePromise, rejectPromise) => {
    if (signal?.aborted) {
      rejectPromise(new Error('Agent run aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolvePromise();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      rejectPromise(new Error('Agent run aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function generateWithRetry(
  ai: GoogleGenAI,
  req: Parameters<GoogleGenAI['models']['generateContent']>[0],
  onRetry: (attempt: number, delayMs: number, message: string) => void,
  signal?: AbortSignal,
) {
  const backoffs = [2000, 5000, 10000];
  let lastErr: unknown;
  for (let attempt = 0; attempt <= backoffs.length; attempt++) {
    if (signal?.aborted) throw new Error('Agent run aborted');
    try {
      return await ai.models.generateContent(req);
    } catch (err) {
      lastErr = err;
      if (attempt === backoffs.length || !isTransientVertexError(err)) {
        throw err;
      }
      const delayMs = backoffs[attempt];
      onRetry(attempt + 1, delayMs, formatErrorWithCause(err));
      await sleepAbortable(delayMs, signal);
    }
  }
  throw lastErr;
}

export async function runVertexAgent(params: RunAgentParams): Promise<RunAgentOutput> {
  if (!params.config.gcpProjectId) {
    throw new Error(
      'GCP_PROJECT_ID is not configured. Set GCP_PROJECT_ID in .env or environment variables so Vertex AI Gemini can run.',
    );
  }

  const startedAt = Date.now();
  const agentFile = join(params.repoDir, '.claude', 'agents', `${params.agentName}.md`);
  if (!existsSync(agentFile)) {
    throw new Error(`Agent definition missing: ${agentFile}`);
  }

  let systemInstruction = stripAgentFrontmatter(readFileSync(agentFile, 'utf8'));
  systemInstruction +=
    '\n\n## Execution Environment Note\nYou are running inside a headless Vertex AI container orchestrator. Use the provided tools (`read_file`, `write_file`, `edit_file`, `list_files`, `grep_files`, `run_shell`). Do not attempt to invoke external interactive skills; follow the built-in instructions in this prompt directly.';

  if (params.launchOptions.recipeId === 'sapui5-to-rust') {
    systemInstruction += `\n\n${getSapUi5AgentOverlay(params.agentName, params.launchOptions)}`;
  } else if (params.launchOptions.recipeId === 'collaborative-greenfield') {
    systemInstruction += `\n\n${getGreenfieldAgentOverlay(params.agentName, params.launchOptions)}`;
  }

  const rangeClause = params.agentName.startsWith('factory-reviewer-')
    ? params.reviewRange
      ? ` Review range: ${params.reviewRange}.`
      : ' Review range: whole diff.'
    : '';

  const userPrompt = `Job ${params.jobId}. Job dir: ${params.jobDir}. Worktree: ${params.worktree}. Round: ${params.round}. Spec round: ${params.specRound}.${rangeClause} Follow your agent instructions.`;

  const location = /^gemini-[34]/i.test(params.model) ? 'global' : params.config.vertexLocation;

  const ai = new GoogleGenAI({
    vertexai: true,
    project: params.config.gcpProjectId,
    location,
    httpOptions: { timeout: 600_000 },
  });

  params.onEvent({
    type: 'agent:start',
    stage: params.stageLabel,
    agent: params.agentName,
    model: params.model,
    location,
    message: `Starting ${params.agentName} on ${params.model} (${location})`,
  });

  const contents: Content[] = [{ role: 'user', parts: [{ text: userPrompt }] }];
  const maxTurns = params.agentName === 'factory-builder' ? 65 : 32;
  const reqFile = expectedArtifactFile(params.agentName, params.round, params.specRound);
  let totalTokens = 0;
  let promptTokens = 0;
  let outputTokens = 0;
  let cachedTokens = 0;
  let lastText = '';
  let nudges = 0;
  let parsed: ParsedAgentResult | null = null;

  const toolCtx = {
    agentName: params.agentName,
    round: params.round,
    jobDir: params.jobDir,
    worktree: params.worktree,
    repoDir: params.repoDir,
    core: params.core,
    signal: params.signal,
    onTerminalChunk: (chunk: string) => {
      params.onEvent({
        type: 'terminal:chunk',
        stage: params.stageLabel,
        agent: params.agentName,
        output: chunk,
      });
    },
  };

  for (let turn = 0; turn < maxTurns; turn++) {
    if (params.signal?.aborted) {
      throw new Error('Agent run aborted');
    }

    const response = await generateWithRetry(
      ai,
      {
        model: params.model,
        contents,
        config: {
          systemInstruction,
          temperature: 0.2,
          tools: [{ functionDeclarations: AGENT_TOOL_DECLARATIONS }],
        },
      },
      (attempt, delayMs, errMsg) => {
        params.onEvent({
          type: 'agent:thought',
          stage: params.stageLabel,
          agent: params.agentName,
          message: `Transient Vertex error (retry ${attempt}/3 in ${delayMs / 1000}s): ${errMsg.slice(0, 200)}`,
        });
      },
      params.signal,
    );

    const uMeta = response.usageMetadata;
    const turnPrompt = (uMeta?.promptTokenCount ?? 0) + (uMeta?.toolUsePromptTokenCount ?? 0);
    const turnOutput = (uMeta?.candidatesTokenCount ?? 0) + (uMeta?.thoughtsTokenCount ?? 0);
    const turnCached = uMeta?.cachedContentTokenCount ?? 0;
    const turnTokens = uMeta?.totalTokenCount ?? (turnPrompt + turnOutput);
    promptTokens += turnPrompt;
    outputTokens += turnOutput;
    cachedTokens += turnCached;
    totalTokens += turnTokens;

    const runningCostUsd = calculateDetailedCost({
      model: params.model,
      promptTokens,
      outputTokens,
      cachedTokens,
      totalTokens,
    });

    params.onEvent({
      type: 'usage:live',
      stage: params.stageLabel,
      agent: params.agentName,
      model: params.model,
      location,
      tokens: totalTokens,
      promptTokens,
      outputTokens,
      cachedTokens,
      estimatedCostUsd: runningCostUsd,
    });

    const candidate = response.candidates?.[0];
    const finishReason = candidate?.finishReason;
    if (finishReason && finishReason !== 'STOP') {
      params.onEvent({
        type: 'agent:thought',
        stage: params.stageLabel,
        agent: params.agentName,
        message: `Model turn ended with finishReason=${finishReason}`,
      });
    }

    const candidateContent = candidate?.content;
    if (candidateContent) {
      contents.push(candidateContent);
    }

    const textParts = (candidateContent?.parts || [])
      .map((p) => p.text)
      .filter((t): t is string => Boolean(t && t.trim()));
    if (textParts.length > 0) {
      lastText = textParts.join('\n');
      params.onEvent({
        type: 'agent:thought',
        stage: params.stageLabel,
        agent: params.agentName,
        message: lastText.slice(0, 1200),
      });
    }

    const calls = response.functionCalls || [];
    if (calls.length === 0) {
      parsed = parseResultLine(lastText);
      const isBlockedOrRejected = Boolean(
        parsed &&
          (parsed.fields.blocked !== undefined ||
            parsed.bare === 'blocked' ||
            parsed.raw.startsWith('RESULT: blocked') ||
            parsed.fields.decision === 'reject'),
      );
      const artifactMissing = Boolean(
        reqFile && !isBlockedOrRejected && !existsSync(join(params.jobDir, reqFile)),
      );

      if (parsed && !artifactMissing) {
        break;
      }

      if (nudges < 3) {
        nudges += 1;
        const missingParts: string[] = [];
        if (artifactMissing && reqFile) {
          missingParts.push(
            `You have NOT written "${join(params.jobDir, reqFile)}" yet — call the \`write_file\` tool to create it now.`,
          );
        }
        if (!parsed) {
          missingParts.push(
            'Your response did not end with the required `RESULT: ...` line matching your agent instructions.',
          );
        }
        contents.push({
          role: 'user',
          parts: [
            {
              text: `${missingParts.join(' ')} Complete that now and finish with the exact \`RESULT: ...\` line.`,
            },
          ],
        });
        continue;
      }
      break;
    }

    const responseParts: Part[] = [];
    for (const call of calls) {
      const fnName = call.name || '';
      const fnArgs = (call.args || {}) as Record<string, unknown>;
      params.onEvent({
        type: 'tool:call',
        stage: params.stageLabel,
        agent: params.agentName,
        toolName: fnName,
        toolArgs: fnArgs,
      });

      const resultObj = await executeAgentTool(toolCtx, fnName, fnArgs);
      const previewOut = JSON.stringify(resultObj).slice(0, 800);
      params.onEvent({
        type: 'tool:result',
        stage: params.stageLabel,
        agent: params.agentName,
        toolName: fnName,
        output: previewOut,
      });

      responseParts.push({
        functionResponse: {
          id: call.id,
          name: fnName,
          response: resultObj,
        },
      });
    }

    contents.push({ role: 'user', parts: responseParts });
  }

  if (!parsed) {
    parsed = parseResultLine(lastText);
  }

  const estimatedCostUsd = calculateDetailedCost({
    model: params.model,
    promptTokens,
    outputTokens,
    cachedTokens,
    totalTokens,
  });
  const durationMs = Date.now() - startedAt;
  params.onEvent({
    type: 'agent:done',
    stage: params.stageLabel,
    agent: params.agentName,
    model: params.model,
    location,
    tokens: totalTokens,
    promptTokens,
    outputTokens,
    cachedTokens,
    estimatedCostUsd,
    durationMs,
    message: parsed?.raw || 'Completed without RESULT line',
  });

  return {
    text: lastText,
    result: parsed,
    tokens: totalTokens,
    promptTokens,
    outputTokens,
    cachedTokens,
    estimatedCostUsd,
    durationMs,
  };
}
