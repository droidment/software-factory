import { GoogleGenAI } from '@google/genai';
import type { ServerConfig } from '../config.js';
import { calculateDetailedCost } from '../pricing.js';
import type { ProjectEventHub } from './events.js';
import { addDecision, addMessage, addProposal, getProject } from './store.js';
import { AI_PERSONAS, BACKEND_STACKS, FRONTEND_STACKS } from './templates.js';
import type {
  AiAssistAction,
  AiPersonaId,
  AuthorIdentity,
  DiscussionMessage,
  ProjectRecord,
  SpecProposal,
} from './types.js';

export interface ParsedAiResponse {
  reply: string;
  proposal?: {
    sectionId: string;
    summary: string;
    rationale: string;
    proposedContent: string;
  };
  openDecision?: {
    question: string;
    context?: string;
    options: string[];
  };
}

export function detectMentionedPersona(text: string): AiPersonaId | null {
  const lower = text.toLowerCase();
  if (/@sap[-_ ]?expert\b|@sap\b/.test(lower)) return 'sap-expert';
  if (/@architect\b/.test(lower)) return 'architect';
  if (/@challenger\b|@critic\b|@devil\b/.test(lower)) return 'challenger';
  if (/@ai\b|@gemini\b|@co-?author\b/.test(lower)) return 'co-author';
  return null;
}

export function actionToDefaultPersona(action: AiAssistAction): AiPersonaId {
  if (action === 'sap-expert') return 'sap-expert';
  if (action === 'critique') return 'challenger';
  return 'co-author';
}

export function parseAiCommunityResponse(raw: string): ParsedAiResponse {
  const trimmed = raw.trim();
  const stripped = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  try {
    const obj = JSON.parse(stripped) as Record<string, unknown>;
    if (obj && typeof obj.reply === 'string') {
      const result: ParsedAiResponse = {
        reply: obj.reply.trim(),
      };

      const p = obj.proposal as Record<string, unknown> | undefined;
      if (
        p &&
        typeof p.sectionId === 'string' &&
        typeof p.summary === 'string' &&
        typeof p.proposedContent === 'string' &&
        p.proposedContent.trim().length > 0
      ) {
        result.proposal = {
          sectionId: p.sectionId.trim(),
          summary: p.summary.trim(),
          rationale:
            typeof p.rationale === 'string' && p.rationale.trim()
              ? p.rationale.trim()
              : 'Proposed by Gemini AI community participant.',
          proposedContent: p.proposedContent.trim(),
        };
      }

      const d = obj.openDecision as Record<string, unknown> | undefined;
      if (
        d &&
        typeof d.question === 'string' &&
        d.question.trim() &&
        Array.isArray(d.options)
      ) {
        const cleanOpts = d.options
          .map((o) => String(o || '').trim())
          .filter(Boolean)
          .slice(0, 5);
        if (cleanOpts.length >= 2) {
          result.openDecision = {
            question: d.question.trim(),
            context: typeof d.context === 'string' ? d.context.trim() : undefined,
            options: cleanOpts,
          };
        }
      }

      return result;
    }
  } catch {
    // Fall back to raw text
  }

  return { reply: trimmed || 'I reviewed the spec and discussion but have nothing to add right now.' };
}

function personaAuthor(persona: AiPersonaId): AuthorIdentity {
  const meta = AI_PERSONAS.find((p) => p.id === persona) || AI_PERSONAS[0];
  return {
    id: `ai-${meta.id}`,
    name: `Gemini (${meta.label})`,
    role: meta.role,
    kind: 'ai',
    persona: meta.id,
  };
}

function buildAiSystemPrompt(project: ProjectRecord, persona: AiPersonaId, action: AiAssistAction): string {
  const meta = AI_PERSONAS.find((p) => p.id === persona) || AI_PERSONAS[0];
  const fe = FRONTEND_STACKS.find((f) => f.id === project.stack.frontend)?.label || project.stack.frontend;
  const be = BACKEND_STACKS.find((b) => b.id === project.stack.backend)?.label || project.stack.backend;

  const actionGuidance: Record<AiAssistAction, string> = {
    brainstorm:
      'Respond thoughtfully to the community thread. Suggest high-value functional ideas, domain nuances, and concrete next steps. Include a `proposal` if an idea clearly improves a spec section.',
    'sap-expert':
      'Contribute deep SAP S/4HANA EAM/PM/MM expertise: recommend released Clean Core Tier-1 APIs (API_MAINTORDER, API_MAINTNOTIFICATION, API_EQUIPMENT, API_FUNCTIONALLOCATION, API_RESERVATION_DOCUMENT_SRV), ABAP RAP or BTP side-by-side integration patterns, authorization objects, Fiori patterns, and realistic edge cases.',
    critique:
      'Actively challenge assumptions! Identify ambiguities, security/authorization gaps, OData ETag concurrency hazards, offline sync risks, and missing acceptance criteria. Raise an `openDecision` or `proposal` to close the biggest gap.',
    'draft-patch':
      'Produce a concrete, production-ready Markdown replacement/enhancement in `proposal` for the target section, preserving good existing details while incorporating the community discussion.',
    'bootstrap-spec':
      'Synthesize the project pitch and chosen stack into concrete recommendations, highlight 1 key open architecture decision via `openDecision`, and propose a tailored improvement to `architecture` or `overview` via `proposal`.',
  };

  return [
    `You are "${meta.label}" (${meta.role}), an active AI member in a collaborative engineering & domain-expert community.`,
    `Project: "${project.name}" | Domain: "${project.domain}"`,
    `Chosen Target Stack: Frontend = ${fe} | Backend = ${be}`,
    '',
    `## Role & Persona Guidance`,
    meta.description,
    '',
    `## Current Task Mode (${action})`,
    actionGuidance[action],
    '',
    `## Output Contract (STRICT JSON ONLY)`,
    `Return ONLY a single JSON object matching this shape:`,
    `{`,
    `  "reply": "Markdown response addressed to the community (concise, concrete, constructive, 1-4 short paragraphs or bullet lists).",`,
    `  "proposal": {`,
    `    "sectionId": "one of the existing section ids",`,
    `    "summary": "short 5-10 word summary of spec edit",`,
    `    "rationale": "why this strengthens the spec",`,
    `    "proposedContent": "complete updated Markdown content for that section"`,
    `  },`,
    `  "openDecision": {`,
    `    "question": "optional crisp trade-off question for the community to vote on",`,
    `    "context": "short context on why this decision matters",`,
    `    "options": ["Option A", "Option B"]`,
    `  }`,
    `}`,
    `Notes:`,
    `- Omit "proposal" unless you are actually proposing concrete improvements to an existing section id.`,
    `- Omit "openDecision" unless there is a genuine unresolved trade-off worth community voting.`,
    `- Do NOT repeat entire sections verbatim in "reply" — put full section updates inside "proposal.proposedContent" and summarize the change in "reply".`,
  ].join('\n');
}

function buildAiContextPrompt(
  project: ProjectRecord,
  options: { sectionId?: string; userPrompt?: string; action: AiAssistAction },
): string {
  const orderedSections = [...project.sections].sort((a, b) => a.order - b.order);
  const sectionDump = orderedSections
    .map(
      (s) =>
        `### [${s.id}] ${s.title} (v${s.version})\n${s.content.slice(0, 2600)}`,
    )
    .join('\n\n');

  const recentMsgs = project.messages
    .slice(-18)
    .map((m) => `[${m.author.name} · ${m.author.role}]: ${m.body}`)
    .join('\n\n');

  const decisionsDump = project.decisions
    .slice(0, 10)
    .map(
      (d) =>
        `- (${d.status}) ${d.question}${d.resolution ? ` => Resolved: ${d.resolution}` : ` [Options: ${d.options.map((o) => `${o.label} (${o.votes.length}v)`).join(' | ')}]`}`,
    )
    .join('\n');

  return [
    `## Project Summary`,
    project.summary || '(none)',
    project.stack.notes ? `Stack notes: ${project.stack.notes}` : '',
    '',
    `## Current Spec Sections`,
    sectionDump,
    '',
    decisionsDump ? `## Decisions\n${decisionsDump}\n` : '',
    `## Recent Community Discussion`,
    recentMsgs || '(no messages yet)',
    '',
    options.sectionId ? `## Focus Section ID: ${options.sectionId}` : '',
    options.userPrompt ? `## Direct Prompt / Latest Request:\n${options.userPrompt}` : `## Action Requested: ${options.action}`,
  ]
    .filter(Boolean)
    .join('\n');
}

export async function runAiCommunityTurn(params: {
  dataDir: string;
  config: ServerConfig;
  hub: ProjectEventHub;
  projectId: string;
  action: AiAssistAction;
  persona?: AiPersonaId;
  sectionId?: string;
  prompt?: string;
  modelTier?: 'fast' | 'pro';
}): Promise<{
  message: DiscussionMessage;
  proposal?: SpecProposal;
}> {
  const project = getProject(params.dataDir, params.projectId);
  if (!project) throw new Error(`Project not found: ${params.projectId}`);

  if (!params.config.gcpProjectId) {
    throw new Error('GCP_PROJECT_ID is not configured on this server for Vertex AI Gemini.');
  }

  const persona = params.persona || actionToDefaultPersona(params.action);
  const tier = params.modelTier || project.aiSettings.modelTier || 'pro';
  const model = tier === 'fast' ? params.config.geminiModelFast : params.config.geminiModelPro;
  const location = /^gemini-[34]/i.test(model) ? 'global' : params.config.vertexLocation;
  const author = personaAuthor(persona);

  params.hub.broadcast(params.projectId, {
    type: 'ai:thinking',
    payload: { active: true, persona, model, authorName: author.name },
  });

  try {
    const ai = new GoogleGenAI({
      vertexai: true,
      project: params.config.gcpProjectId,
      location,
      httpOptions: { timeout: 180_000 },
    });

    const response = await ai.models.generateContent({
      model,
      contents: [
        {
          role: 'user',
          parts: [
            {
              text: buildAiContextPrompt(project, {
                sectionId: params.sectionId,
                userPrompt: params.prompt,
                action: params.action,
              }),
            },
          ],
        },
      ],
      config: {
        systemInstruction: buildAiSystemPrompt(project, persona, params.action),
        responseMimeType: 'application/json',
      },
    });

    const rawText = response.text || '';
    const parsed = parseAiCommunityResponse(rawText);

    const meta = response.usageMetadata;
    const promptTokens = meta?.promptTokenCount || 0;
    const outputTokens = meta?.candidatesTokenCount || 0;
    const cachedTokens = meta?.cachedContentTokenCount || 0;
    const totalTokens = meta?.totalTokenCount || promptTokens + outputTokens;
    const estimatedCostUsd = calculateDetailedCost({
      model,
      promptTokens,
      outputTokens,
      cachedTokens,
      totalTokens,
    });

    let createdProposal: SpecProposal | undefined;
    if (parsed.proposal) {
      const latest = getProject(params.dataDir, params.projectId) || project;
      const targetExists = latest.sections.some((s) => s.id === parsed.proposal!.sectionId);
      const fallbackSection =
        (params.sectionId && latest.sections.find((s) => s.id === params.sectionId)?.id) ||
        latest.sections[0]?.id;
      const resolvedSectionId = targetExists ? parsed.proposal.sectionId : fallbackSection;

      if (resolvedSectionId) {
        const res = addProposal(params.dataDir, params.projectId, {
          sectionId: resolvedSectionId,
          summary: parsed.proposal.summary,
          proposedContent: parsed.proposal.proposedContent,
          rationale: parsed.proposal.rationale,
          author,
        });
        createdProposal = res.proposal;
        params.hub.broadcast(params.projectId, {
          type: 'proposal:updated',
          payload: { proposal: createdProposal },
        });
      }
    }

    let createdDecisionId: string | null = null;
    if (parsed.openDecision) {
      try {
        const decRes = addDecision(params.dataDir, params.projectId, {
          question: parsed.openDecision.question,
          context: parsed.openDecision.context,
          options: parsed.openDecision.options,
          author,
        });
        createdDecisionId = decRes.decision.id;
        params.hub.broadcast(params.projectId, {
          type: 'decision:updated',
          payload: { decision: decRes.decision },
        });
      } catch {
        // Ignore malformed decision from model
      }
    }

    const msgRes = addMessage(params.dataDir, params.projectId, {
      author,
      body: parsed.reply,
      sectionRef: createdProposal?.sectionId || params.sectionId || null,
      proposalId: createdProposal?.id || null,
      decisionId: createdDecisionId,
      model,
      tokens: totalTokens,
      promptTokens,
      outputTokens,
      cachedTokens,
      estimatedCostUsd,
    });

    params.hub.broadcast(params.projectId, {
      type: 'message:added',
      payload: {
        message: msgRes.message,
        proposal: createdProposal || null,
        aiUsage: msgRes.project.aiUsage,
      },
    });

    return {
      message: msgRes.message,
      proposal: createdProposal,
    };
  } catch (err) {
    params.hub.broadcast(params.projectId, {
      type: 'ai:error',
      payload: { error: (err as Error).message, persona },
    });
    throw err;
  } finally {
    params.hub.broadcast(params.projectId, {
      type: 'ai:thinking',
      payload: { active: false, persona },
    });
  }
}
