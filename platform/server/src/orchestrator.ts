import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import type { Response } from 'express';
import type { ServerConfig } from './config.js';
import { loadFactoryCore, type FactoryCoreModule } from './core-bridge.js';
import {
  type FactoryJob,
  type JobCliOptions,
  createLocalJob,
  getJob,
  readWorkspaceConfig,
  runJobCli,
  spawnJobCliStreaming,
} from './factory-cli.js';
import { getWorkspace } from './ingest.js';
import type { WorkspaceMetadata } from './recipes/types.js';
import { runVertexAgent } from './vertex-runner.js';

export interface LiveRunMeta {
  stage: string;
  agent: string;
  model: string;
  location?: string;
  tokens: number;
  promptTokens: number;
  outputTokens: number;
  cachedTokens: number;
  estimatedCostUsd: number;
}

export interface UsageDetailEntry {
  stage: string;
  agent: string;
  model: string;
  tokens: number;
  promptTokens: number;
  outputTokens: number;
  cachedTokens: number;
  costUsd: number;
  durationMs: number;
  at: string;
}

export interface JobEvent {
  seq: number;
  ts: string;
  workspaceId: string;
  jobId: string;
  type: string;
  stage?: string;
  agent?: string;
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
  job?: FactoryJob;
}

interface ActiveRun {
  key: string;
  workspaceId: string;
  jobId: string;
  controller: AbortController;
  startedAt: string;
}

export class FactoryOrchestrator {
  private config: ServerConfig;
  private activeRuns = new Map<string, ActiveRun>();
  private liveRunMeta = new Map<string, LiveRunMeta>();
  private subscribers = new Map<string, Set<Response>>();
  private globalSubscribers = new Set<Response>();
  private seqCounter = 0;

  constructor(config: ServerConfig) {
    this.config = config;
  }

  private runKey(workspaceId: string, jobId: string): string {
    return `${workspaceId}:${jobId}`;
  }

  public isRunning(workspaceId: string, jobId: string): boolean {
    return this.activeRuns.has(this.runKey(workspaceId, jobId));
  }

  public getActiveCount(): number {
    return this.activeRuns.size;
  }

  public getActiveKeys(): string[] {
    return [...this.activeRuns.keys()];
  }

  public getLiveRunMeta(workspaceId: string, jobId: string): LiveRunMeta | null {
    return this.liveRunMeta.get(this.runKey(workspaceId, jobId)) || null;
  }

  private usageDetailsPath(workspaceId: string, jobId: string): string {
    const dir = join(this.config.dataDir, 'workspaces', workspaceId, 'usage-details');
    mkdirSync(dir, { recursive: true });
    return join(dir, `${jobId}.json`);
  }

  public readUsageDetails(workspaceId: string, jobId: string): UsageDetailEntry[] {
    const file = this.usageDetailsPath(workspaceId, jobId);
    if (!existsSync(file)) return [];
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as UsageDetailEntry[];
    } catch {
      return [];
    }
  }

  private appendUsageDetail(workspaceId: string, jobId: string, entry: UsageDetailEntry): void {
    try {
      const existing = this.readUsageDetails(workspaceId, jobId);
      existing.push(entry);
      writeFileSync(this.usageDetailsPath(workspaceId, jobId), `${JSON.stringify(existing, null, 2)}\n`, 'utf8');
    } catch {
      // non-fatal
    }
  }

  private eventLogPath(workspaceId: string, jobId: string): string {
    const dir = join(this.config.dataDir, 'workspaces', workspaceId, 'events');
    mkdirSync(dir, { recursive: true });
    return join(dir, `${jobId}.ndjson`);
  }

  public readRecentEvents(workspaceId: string, jobId: string, limit = 250): JobEvent[] {
    const file = this.eventLogPath(workspaceId, jobId);
    if (!existsSync(file)) return [];
    const lines = readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter(Boolean);
    return lines
      .slice(-limit)
      .map((l) => {
        try {
          return JSON.parse(l) as JobEvent;
        } catch {
          return null;
        }
      })
      .filter((e): e is JobEvent => e !== null);
  }

  public emit(workspaceId: string, jobId: string, partial: Omit<JobEvent, 'seq' | 'ts' | 'workspaceId' | 'jobId'>): void {
    const event: JobEvent = {
      seq: ++this.seqCounter,
      ts: new Date().toISOString(),
      workspaceId,
      jobId,
      ...partial,
    };

    const key = this.runKey(workspaceId, jobId);
    if (partial.type === 'agent:start' && partial.model) {
      this.liveRunMeta.set(key, {
        stage: partial.stage || '',
        agent: partial.agent || '',
        model: partial.model,
        location: partial.location,
        tokens: 0,
        promptTokens: 0,
        outputTokens: 0,
        cachedTokens: 0,
        estimatedCostUsd: 0,
      });
    } else if (partial.type === 'usage:live' && partial.model) {
      this.liveRunMeta.set(key, {
        stage: partial.stage || '',
        agent: partial.agent || '',
        model: partial.model,
        location: partial.location,
        tokens: partial.tokens ?? 0,
        promptTokens: partial.promptTokens ?? 0,
        outputTokens: partial.outputTokens ?? 0,
        cachedTokens: partial.cachedTokens ?? 0,
        estimatedCostUsd: partial.estimatedCostUsd ?? 0,
      });
    } else if (partial.type === 'agent:done') {
      this.liveRunMeta.delete(key);
    }

    try {
      appendFileSync(this.eventLogPath(workspaceId, jobId), `${JSON.stringify(event)}\n`, 'utf8');
    } catch {
      // non-fatal if disk write fails temporarily
    }

    const payload = `data: ${JSON.stringify(event)}\n\n`;
    const subs = this.subscribers.get(this.runKey(workspaceId, jobId));
    if (subs) {
      for (const res of subs) {
        res.write(payload);
      }
    }
    for (const res of this.globalSubscribers) {
      res.write(payload);
    }
  }

  public subscribeJob(workspaceId: string, jobId: string, res: Response): () => void {
    const key = this.runKey(workspaceId, jobId);
    let set = this.subscribers.get(key);
    if (!set) {
      set = new Set();
      this.subscribers.set(key, set);
    }
    set.add(res);
    return () => {
      set?.delete(res);
      if (set && set.size === 0) this.subscribers.delete(key);
    };
  }

  public subscribeAll(res: Response): () => void {
    this.globalSubscribers.add(res);
    return () => {
      this.globalSubscribers.delete(res);
    };
  }

  public stopJob(workspaceId: string, jobId: string): boolean {
    const run = this.activeRuns.get(this.runKey(workspaceId, jobId));
    if (!run) return false;
    run.controller.abort();
    return true;
  }

  public async startJob(workspaceId: string, jobId: string): Promise<{ started: boolean; reason?: string }> {
    const key = this.runKey(workspaceId, jobId);
    if (this.activeRuns.has(key)) {
      return { started: false, reason: 'Job is already running' };
    }
    if (this.activeRuns.size >= this.config.maxConcurrency) {
      return {
        started: false,
        reason: `Max concurrency (${this.config.maxConcurrency}) reached`,
      };
    }

    const ws = getWorkspace(this.config.dataDir, workspaceId);
    if (!ws) throw new Error(`Workspace not found: ${workspaceId}`);

    const controller = new AbortController();
    const run: ActiveRun = {
      key,
      workspaceId,
      jobId,
      controller,
      startedAt: new Date().toISOString(),
    };
    this.activeRuns.set(key, run);

    // Fire and forget loop
    void this.runLoop(ws, jobId, controller.signal).finally(() => {
      this.activeRuns.delete(key);
      this.liveRunMeta.delete(key);
    });

    return { started: true };
  }

  private hasRealWasmPreview(dir: string): boolean {
    if (!existsSync(join(dir, 'index.html'))) return false;
    try {
      return readdirSync(dir).some((f) => f.endsWith('.wasm'));
    } catch {
      return false;
    }
  }

  private syncWasmPreview(ws: WorkspaceMetadata, job: FactoryJob): void {
    const candidates = [
      job.worktree ? join(job.worktree, 'rust-app', 'dist') : null,
      job.worktree ? join(job.worktree, 'frontend', 'dist') : null,
      join(ws.repoDir, 'rust-app', 'dist'),
      join(ws.repoDir, 'frontend', 'dist'),
    ].filter((p): p is string => Boolean(p && this.hasRealWasmPreview(p)));

    if (candidates.length === 0) return;

    const previewDest = join(this.config.dataDir, 'previews', ws.id, job.id);
    if (existsSync(previewDest)) {
      rmSync(previewDest, { recursive: true, force: true });
    }
    mkdirSync(previewDest, { recursive: true });
    cpSync(candidates[0], previewDest, { recursive: true });
    this.emit(ws.id, job.id, {
      type: 'preview:ready',
      stage: job.stage,
      message: 'Live WASM preview updated',
    });
  }

  private normalizeModelName(model: string): string {
    if (model === 'gemini-2.5-flash' || model === 'gemini-3-flash-preview') return this.config.geminiModelFast;
    if (model === 'gemini-2.5-pro' || model === 'gemini-3.1-pro-preview') return this.config.geminiModelPro;
    return model;
  }

  private resolveStageModel(ws: WorkspaceMetadata, cfg: Record<string, unknown>, stage: string, risk?: string | null): string {
    const models = (cfg.models as Record<string, unknown>) || {};
    if (stage === 'reviewer') {
      const rev = (models.reviewer as Record<string, string>) || {};
      const chosen = rev[risk || 'medium'] || ws.options.modelFast || this.config.geminiModelFast;
      return this.normalizeModelName(chosen);
    }
    const configured = models[stage];
    if (typeof configured === 'string' && configured.startsWith('gemini')) {
      return this.normalizeModelName(configured);
    }
    const fallback =
      stage === 'intake'
        ? ws.options.modelFast || this.config.geminiModelFast
        : ws.options.modelPro || this.config.geminiModelPro;
    return this.normalizeModelName(fallback);
  }

  private async runStageWithRetry(
    ws: WorkspaceMetadata,
    core: FactoryCoreModule,
    cliOpts: JobCliOptions,
    job: FactoryJob,
    agentName: string,
    stageLabel: string,
    model: string,
    reviewRange: string | null,
    signal: AbortSignal,
    applyResult: (res: Awaited<ReturnType<typeof runVertexAgent>>) => Promise<void> | void,
  ): Promise<boolean> {
    const jobDir = join(ws.repoDir, 'factory', 'jobs', job.id);
    let lastError = '';

    for (let attempt = 1; attempt <= 2; attempt++) {
      if (signal.aborted) return false;
      try {
        const out = await runVertexAgent({
          config: this.config,
          core,
          agentName,
          stageLabel,
          model,
          jobId: job.id,
          jobDir,
          worktree: job.worktree,
          repoDir: ws.repoDir,
          round: job.round,
          specRound: job.specRound,
          reviewRange,
          launchOptions: ws.options,
          signal,
          onEvent: (ev) => this.emit(ws.id, job.id, ev),
        });

        if (out.tokens > 0) {
          this.appendUsageDetail(ws.id, job.id, {
            stage: stageLabel,
            agent: agentName,
            model,
            tokens: out.tokens,
            promptTokens: out.promptTokens,
            outputTokens: out.outputTokens,
            cachedTokens: out.cachedTokens,
            costUsd: out.estimatedCostUsd,
            durationMs: out.durationMs,
            at: new Date().toISOString(),
          });
          try {
            runJobCli(cliOpts, [
              'usage',
              job.id,
              '--stage',
              stageLabel,
              '--model',
              model,
              '--tokens',
              String(out.tokens),
              '--ms',
              String(out.durationMs),
            ]);
          } catch {
            // non-fatal
          }
        }

        if (out.result?.fields.blocked !== undefined || out.result?.bare === 'blocked' || out.result?.raw.startsWith('RESULT: blocked')) {
          const reason = out.result.fields.reason || 'Agent reported blocked';
          runJobCli(cliOpts, ['block', job.id, '--reason', reason]);
          return true;
        }

        await applyResult(out);
        return true;
      } catch (err) {
        lastError = (err as Error).message;
        this.emit(ws.id, job.id, {
          type: 'agent:error',
          stage: stageLabel,
          agent: agentName,
          message: `Attempt ${attempt} failed: ${lastError}`,
        });
      }
    }

    // Rule 3 of SKILL.md: if an agent fails twice, block the job for human inspection
    try {
      runJobCli(cliOpts, [
        'block',
        job.id,
        '--reason',
        `Stage "${stageLabel}" (${agentName}) failed twice: ${lastError.slice(0, 300)}`,
      ]);
    } catch {
      // ignore if already blocked/terminal
    }
    return false;
  }

  private async runLoop(ws: WorkspaceMetadata, jobId: string, signal: AbortSignal): Promise<void> {
    const core = await loadFactoryCore(this.config.factoryRepoRoot);
    const cliOpts: JobCliOptions = {
      repoDir: ws.repoDir,
      githubToken: this.config.githubToken || undefined,
    };

    try {
      while (!signal.aborted) {
        const job = getJob(cliOpts, jobId);
        const cfg = readWorkspaceConfig(ws.repoDir);

        this.emit(ws.id, job.id, {
          type: 'job:state',
          stage: job.stage,
          job,
        });

        if (core.TERMINAL.includes(job.stage)) {
          this.syncWasmPreview(ws, job);
          if (job.learn === 'pending') {
            const retroModel = this.resolveStageModel(ws, cfg, 'approver', job.risk);
            await this.runStageWithRetry(
              ws,
              core,
              cliOpts,
              job,
              'factory-retro',
              'retro',
              retroModel,
              null,
              signal,
              () => {
                runJobCli(cliOpts, ['learned', job.id]);
              },
            );
            const updated = getJob(cliOpts, job.id);
            this.emit(ws.id, job.id, { type: 'job:state', stage: updated.stage, job: updated });
          }
          break;
        }

        if (job.stage === 'needs-human') {
          break;
        }

        if (job.stage === 'intake') {
          const model = this.resolveStageModel(ws, cfg, 'intake');
          const ok = await this.runStageWithRetry(
            ws,
            core,
            cliOpts,
            job,
            'factory-intake',
            'intake',
            model,
            null,
            signal,
            (out) => {
              const f = out.result?.fields || {};
              const decision = f.decision || 'accept';
              const args = ['intake', job.id, '--decision', decision];
              if (decision === 'accept') {
                args.push(
                  '--risk',
                  f.risk || 'medium',
                  '--type',
                  f.type || 'feature',
                  '--pain',
                  f.pain || 'low',
                  '--surfaces',
                  f.surfaces || 'ui,logic',
                );
              }
              args.push('--reason', f.reason || 'Intake completed');
              runJobCli(cliOpts, args);
            },
          );
          if (!ok) break;
          continue;
        }

        if (job.stage === 'decompose') {
          const model = this.resolveStageModel(ws, cfg, 'decompose');
          const ok = await this.runStageWithRetry(
            ws,
            core,
            cliOpts,
            job,
            'factory-decompose',
            'decompose',
            model,
            null,
            signal,
            () => {
              const ticketsFile = join(ws.repoDir, 'factory', 'jobs', job.id, 'tickets.json');
              if (job.issue && this.config.githubToken) {
                runJobCli(cliOpts, ['split', job.id]);
                return;
              }
              if (!existsSync(ticketsFile)) {
                throw new Error('tickets.json not written by factory-decompose');
              }
              const tickets = JSON.parse(readFileSync(ticketsFile, 'utf8')) as Array<{
                title: string;
                body: string;
              }>;
              const childIds: string[] = [];
              for (const t of tickets) {
                const child = createLocalJob(cliOpts, t.title, t.body);
                childIds.push(child.id);
              }
              runJobCli(cliOpts, [
                'reject',
                job.id,
                '--reason',
                `Decomposed into local sub-jobs: ${childIds.join(', ')}`,
              ]);
            },
          );
          if (!ok) break;
          continue;
        }

        if (job.stage === 'design') {
          const model = this.resolveStageModel(ws, cfg, 'design');
          const ok = await this.runStageWithRetry(
            ws,
            core,
            cliOpts,
            job,
            'factory-design',
            'design',
            model,
            null,
            signal,
            () => {
              runJobCli(cliOpts, ['design-done', job.id]);
            },
          );
          if (!ok) break;
          continue;
        }

        if (job.stage === 'spec') {
          const model = this.resolveStageModel(ws, cfg, 'spec');
          const ok = await this.runStageWithRetry(
            ws,
            core,
            cliOpts,
            job,
            'factory-spec',
            'spec',
            model,
            null,
            signal,
            () => {
              runJobCli(cliOpts, ['spec-done', job.id]);
            },
          );
          if (!ok) break;
          continue;
        }

        if (job.stage === 'grill') {
          const model = this.resolveStageModel(ws, cfg, 'grill');
          const ok = await this.runStageWithRetry(
            ws,
            core,
            cliOpts,
            job,
            'factory-grill',
            'grill',
            model,
            null,
            signal,
            (out) => {
              const f = out.result?.fields || {};
              const result = f.result || 'ask';
              runJobCli(cliOpts, [
                'grill',
                job.id,
                '--result',
                result,
                '--summary',
                f.summary || 'Spec check completed',
              ]);
            },
          );
          if (!ok) break;
          continue;
        }

        if (job.stage === 'build') {
          const model = this.resolveStageModel(ws, cfg, 'builder');
          const ok = await this.runStageWithRetry(
            ws,
            core,
            cliOpts,
            job,
            'factory-builder',
            'build',
            model,
            null,
            signal,
            async () => {
              this.syncWasmPreview(ws, job);
              this.emit(ws.id, job.id, {
                type: 'gate:start',
                stage: 'gate',
                message: 'Running deterministic gate checks (cargo fmt / clippy / test / build & slop scan)...',
              });
              const res = await spawnJobCliStreaming(
                cliOpts,
                ['gate', job.id],
                (chunk) => {
                  this.emit(ws.id, job.id, {
                    type: 'terminal:chunk',
                    stage: 'gate',
                    agent: 'gate',
                    output: chunk,
                  });
                },
                signal,
              );
              this.emit(ws.id, job.id, {
                type: 'gate:done',
                stage: 'gate',
                message: res.code === 0 ? 'Gate passed' : `Gate exited ${res.code}`,
              });
              if (res.code !== 0) {
                throw new Error(`Gate command exited ${res.code}: ${res.out.slice(-400)}`);
              }
              this.syncWasmPreview(ws, job);
            },
          );
          if (!ok) break;
          continue;
        }

        if (job.stage === 'gate') {
          this.emit(ws.id, job.id, {
            type: 'gate:start',
            stage: 'gate',
            message: 'Running deterministic gate checks...',
          });
          const res = await spawnJobCliStreaming(
            cliOpts,
            ['gate', job.id],
            (chunk) => {
              this.emit(ws.id, job.id, {
                type: 'terminal:chunk',
                stage: 'gate',
                agent: 'gate',
                output: chunk,
              });
            },
            signal,
          );
          this.emit(ws.id, job.id, {
            type: 'gate:done',
            stage: 'gate',
            message: res.code === 0 ? 'Gate passed' : `Gate exited ${res.code}`,
          });
          this.syncWasmPreview(ws, job);
          continue;
        }

        if (job.stage === 'review') {
          const revStatus = core.afterReviews(job as unknown as Record<string, unknown>, cfg);
          const pendingNames = new Set(revStatus.pending || []);
          const panel = core.roundReviewers(job as unknown as Record<string, unknown>, job.round);
          const ranges = job.panels?.[String(job.round)]?.ranges;
          const toRun = panel.filter((r) => pendingNames.has(r.name));

          if (toRun.length === 0) break;

          const results = await Promise.all(
            toRun.map((r) => {
              const revModel = this.resolveStageModel(ws, cfg, 'reviewer', job.risk);
              const range = core.reviewRange(ranges, r.name);
              return this.runStageWithRetry(
                ws,
                core,
                cliOpts,
                job,
                `factory-reviewer-${r.name}`,
                'review',
                revModel,
                range,
                signal,
                (out) => {
                  const f = out.result?.fields || {};
                  const verdict = f.verdict || 'fail';
                  runJobCli(cliOpts, [
                    'verdict',
                    job.id,
                    r.name,
                    verdict,
                    '--summary',
                    f.summary || `${r.name} review ${verdict}`,
                  ]);
                },
              );
            }),
          );

          if (results.some((ok) => !ok)) break;
          continue;
        }

        if (job.stage === 'approve') {
          const model = this.resolveStageModel(ws, cfg, 'approver');
          const ok = await this.runStageWithRetry(
            ws,
            core,
            cliOpts,
            job,
            'factory-approver',
            'approve',
            model,
            null,
            signal,
            (out) => {
              const f = out.result?.fields || {};
              const decision = f.decision || 'escalate';
              runJobCli(cliOpts, [
                'approve',
                job.id,
                '--decision',
                decision,
                '--reason',
                f.reason || 'Approver completed',
              ]);
            },
          );
          if (!ok) break;
          continue;
        }

        break;
      }
    } catch (err) {
      this.emit(ws.id, jobId, {
        type: 'agent:error',
        message: `Orchestrator loop error: ${(err as Error).message}`,
      });
    } finally {
      try {
        const finalJob = getJob(cliOpts, jobId);
        this.emit(ws.id, jobId, {
          type: 'job:state',
          stage: finalJob.stage,
          job: finalJob,
        });
      } catch {
        // ignore
      }
    }
  }
}
