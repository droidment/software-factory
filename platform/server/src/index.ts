import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';
import cors from 'cors';
import express, { type Request, type Response } from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { loadServerConfig, type ServerConfig } from './config.js';
import { loadFactoryCore } from './core-bridge.js';
import { exportToGitHub, resolveExportSourceDir, streamProjectZip } from './export.js';
import {
  createLocalJob,
  getJob,
  getJobArtifactList,
  listJobs,
  readJobArtifact,
  readWorkspaceConfig,
  runJobCli,
  type FactoryJob,
} from './factory-cli.js';
import {
  createWorkspace,
  getWorkspace,
  listWorkspaces,
  stageGitClone,
  stageZipUpload,
} from './ingest.js';
import { FactoryOrchestrator, type LiveRunMeta, type UsageDetailEntry } from './orchestrator.js';
import { BLENDED_PRICING_MAP, VERTEX_PRICING, calculateDetailedCost } from './pricing.js';
import { mountProjectRoutes } from './projects/router.js';
import { listRecipes } from './recipes/registry.js';
import { analyzeSapUi5Directory } from './recipes/sapui5-to-rust/analyzer.js';
import { buildSapUi5IssueBody, buildSapUi5IssueTitle } from './recipes/sapui5-to-rust/prompts.js';
import { RUST_TARGETS } from './recipes/sapui5-to-rust/targets.js';
import type { JobLaunchOptions } from './recipes/types.js';

function probeTool(cmd: string, args: string[]): { installed: boolean; version: string | null } {
  try {
    const out = execFileSync(cmd, args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 4000,
    }).trim();
    return { installed: true, version: out.split(/\r?\n/)[0] || 'ok' };
  } catch {
    return { installed: false, version: null };
  }
}

function listTreeSafe(rootDir: string): string[] {
  const files: string[] = [];
  const skip = new Set(['.git', 'node_modules', 'target', '.factory']);
  function walk(dir: string) {
    if (files.length >= 600) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else files.push(relative(rootDir, full).replace(/\\/g, '/'));
    }
  }
  if (existsSync(rootDir)) walk(rootDir);
  return files.sort();
}

export async function createApp(customConfig?: ServerConfig) {
  const config = customConfig || loadServerConfig();
  mkdirSync(join(config.dataDir, 'uploads'), { recursive: true });
  mkdirSync(join(config.dataDir, 'staging'), { recursive: true });
  mkdirSync(join(config.dataDir, 'workspaces'), { recursive: true });
  mkdirSync(join(config.dataDir, 'previews'), { recursive: true });

  const core = await loadFactoryCore(config.factoryRepoRoot);
  const orchestrator = new FactoryOrchestrator(config);
  const app = express();

  app.use(cors());
  app.use(express.json({ limit: '4mb' }));

  const upload = multer({
    dest: join(config.dataDir, 'uploads'),
    limits: { fileSize: config.uploadMaxMb * 1024 * 1024 },
  });

  // Health & toolchain diagnostics
  app.get('/api/health', (_req: Request, res: Response) => {
    const tools = {
      node: probeTool(process.execPath, ['-v']),
      git: probeTool('git', ['--version']),
      gh: probeTool('gh', ['--version']),
      rustc: probeTool('rustc', ['--version']),
      cargo: probeTool('cargo', ['--version']),
      clippy: probeTool('cargo', ['clippy', '--version']),
      rustfmt: probeTool('rustfmt', ['--version']),
      trunk: probeTool('trunk', ['--version']),
      wasmPack: probeTool('wasm-pack', ['--version']),
      sccache: probeTool('sccache', ['--version']),
    };

    res.json({
      ok: true,
      vertex: {
        configured: Boolean(config.gcpProjectId),
        projectId: config.gcpProjectId || null,
        location: config.vertexLocation,
        modelFast: config.geminiModelFast,
        modelPro: config.geminiModelPro,
      },
      concurrency: {
        active: orchestrator.getActiveCount(),
        max: config.maxConcurrency,
        runningKeys: orchestrator.getActiveKeys(),
      },
      tools,
    });
  });

  // Recipes & Rust target options
  app.get('/api/recipes', (_req: Request, res: Response) => {
    res.json({
      recipes: listRecipes(),
      rustTargets: Object.values(RUST_TARGETS),
      pricing: VERTEX_PRICING,
      defaults: {
        modelFast: config.geminiModelFast,
        modelPro: config.geminiModelPro,
        vertexLocation: config.vertexLocation,
      },
    });
  });

  // Stage & statically analyze an uploaded ZIP without starting a job yet
  app.post('/api/analyze/zip', upload.single('file'), (req: Request, res: Response) => {
    if (!req.file) {
      res.status(400).json({ error: 'Missing file upload field "file"' });
      return;
    }
    const stagingId = `stg-${uuidv4().slice(0, 8)}`;
    const stagingDir = join(config.dataDir, 'staging', stagingId);
    try {
      const appDir = stageZipUpload(req.file.path, stagingDir);
      const inventory = analyzeSapUi5Directory(appDir);
      res.json({
        stagingId,
        sourceName: req.file.originalname.replace(/\.zip$/i, ''),
        inventory,
      });
    } catch (err) {
      rmSync(stagingDir, { recursive: true, force: true });
      res.status(400).json({ error: (err as Error).message });
    } finally {
      rmSync(req.file.path, { force: true });
    }
  });

  // Stage & analyze a Git repository URL
  app.post('/api/analyze/git', (req: Request, res: Response) => {
    const schema = z.object({
      repoUrl: z.string().min(4),
      branch: z.string().optional(),
      token: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid request' });
      return;
    }
    const stagingId = `stg-${uuidv4().slice(0, 8)}`;
    const stagingDir = join(config.dataDir, 'staging', stagingId);
    try {
      const appDir = stageGitClone(
        parsed.data.repoUrl,
        parsed.data.branch,
        parsed.data.token || config.githubToken || undefined,
        stagingDir,
      );
      const inventory = analyzeSapUi5Directory(appDir);
      const nameGuess =
        parsed.data.repoUrl.split('/').pop()?.replace(/\.git$/i, '') || 'git-repo';
      res.json({
        stagingId,
        sourceName: nameGuess,
        inventory,
      });
    } catch (err) {
      rmSync(stagingDir, { recursive: true, force: true });
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Create workspace + initial job and optionally start execution immediately
  app.post('/api/jobs', async (req: Request, res: Response) => {
    const schema = z.object({
      stagingId: z.string().min(3),
      name: z.string().min(1),
      sourceType: z.enum(['zip', 'git']),
      repoUrl: z.string().optional(),
      branch: z.string().optional(),
      title: z.string().optional(),
      description: z.string().optional(),
      autoStart: z.boolean().optional().default(true),
      options: z.object({
        recipeId: z.enum(['sapui5-to-rust', 'generic-software']),
        rustTarget: z.enum(['wasm-spa', 'fullstack-ssr', 'native-desktop']).default('wasm-spa'),
        rustFramework: z
          .enum(['leptos', 'dioxus', 'yew', 'axum-htmx', 'tauri', 'slint', 'iced'])
          .default('leptos'),
        odataMode: z.enum(['mock-and-proxy', 'client-only']).default('mock-and-proxy'),
        customInstructions: z.string().optional(),
        planReview: z.enum(['high-pain', 'always', 'never']).default('high-pain'),
        specReview: z.boolean().default(true),
        autoMerge: z.boolean().default(false),
        modelFast: z.string().default(config.geminiModelFast),
        modelPro: z.string().default(config.geminiModelPro),
      }),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid payload' });
      return;
    }

    const stagingDir = join(config.dataDir, 'staging', parsed.data.stagingId);
    if (!existsSync(stagingDir)) {
      res.status(404).json({ error: 'Staging upload expired or not found; please re-upload.' });
      return;
    }

    try {
      // Unwrap single root folder if stagingDir holds one folder
      const top = readdirSync(stagingDir, { withFileTypes: true }).filter((d) => d.name !== '__MACOSX');
      const sourceRoot =
        top.length === 1 && top[0].isDirectory() ? join(stagingDir, top[0].name) : stagingDir;

      const options: JobLaunchOptions = parsed.data.options;
      const inventory =
        options.recipeId === 'sapui5-to-rust' ? analyzeSapUi5Directory(sourceRoot) : null;

      const ws = await createWorkspace({
        dataDir: config.dataDir,
        factoryRepoRoot: config.factoryRepoRoot,
        name: parsed.data.name,
        sourceType: parsed.data.sourceType,
        stagedDir: sourceRoot,
        repoUrl: parsed.data.repoUrl,
        branch: parsed.data.branch,
        options,
        inventory,
      });

      const jobTitle =
        parsed.data.title?.trim() ||
        (inventory ? buildSapUi5IssueTitle(inventory, options) : `Feature: ${parsed.data.name}`);
      const jobBody =
        parsed.data.description?.trim() ||
        (inventory
          ? buildSapUi5IssueBody(inventory, options)
          : parsed.data.options.customInstructions || 'Implement requested task.');

      const job = createLocalJob(
        { repoDir: ws.repoDir, githubToken: config.githubToken || undefined },
        jobTitle,
        jobBody,
      );

      let launch: { started: boolean; reason?: string } = { started: false, reason: 'autoStart=false' };
      if (parsed.data.autoStart) {
        launch = await orchestrator.startJob(ws.id, job.id);
      }

      res.status(201).json({ workspace: ws, job, launch });
    } catch (err) {
      res.status(500).json({ error: (err as Error).message });
    } finally {
      rmSync(stagingDir, { recursive: true, force: true });
    }
  });

  const buildJobUsageSummary = (
    wsId: string,
    j: FactoryJob,
    defaultProModel: string,
    defaultFastModel: string,
    liveRun: LiveRunMeta | null,
  ) => {
    const details = orchestrator.readUsageDetails(wsId, j.id);
    const remainingDetails: UsageDetailEntry[] = [...details];

    const breakdown = (j.usage || []).map((u) => {
      const idx = remainingDetails.findIndex(
        (d) => d.stage === u.stage && d.model === u.model && d.tokens === u.tokens,
      );
      const exact = idx >= 0 ? remainingDetails.splice(idx, 1)[0] : null;
      const costUsd = exact
        ? exact.costUsd
        : calculateDetailedCost({ model: u.model, totalTokens: u.tokens });
      return {
        stage: u.stage,
        model: u.model,
        tokens: u.tokens,
        promptTokens: exact?.promptTokens ?? null,
        outputTokens: exact?.outputTokens ?? null,
        cachedTokens: exact?.cachedTokens ?? null,
        costUsd,
        ms: u.ms ?? exact?.durationMs ?? null,
        at: u.at,
        inFlight: false,
      };
    });

    if (liveRun && liveRun.tokens > 0) {
      breakdown.push({
        stage: liveRun.stage,
        model: liveRun.model,
        tokens: liveRun.tokens,
        promptTokens: liveRun.promptTokens,
        outputTokens: liveRun.outputTokens,
        cachedTokens: liveRun.cachedTokens,
        costUsd: liveRun.estimatedCostUsd,
        ms: null,
        at: new Date().toISOString(),
        inFlight: true,
      });
    }

    const totalEstimatedCostUsd = breakdown.reduce((sum, item) => sum + item.costUsd, 0);
    const totalTokensWithLive = (j.usage || []).reduce((sum, u) => sum + u.tokens, 0) + (liveRun?.tokens ?? 0);
    const activeModel =
      liveRun?.model ||
      j.usage?.at(-1)?.model ||
      (j.stage === 'intake' ? defaultFastModel : defaultProModel);

    return { breakdown, totalEstimatedCostUsd, totalTokensWithLive, activeModel };
  };

  // List all workspaces & jobs across the factory floor
  app.get('/api/jobs', (_req: Request, res: Response) => {
    const workspaces = listWorkspaces(config.dataDir);
    const items: Array<Record<string, unknown>> = [];
    let allRawJobs: Array<Record<string, unknown>> = [];
    let floorTotalCostUsd = 0;
    let floorTotalTokens = 0;

    for (const ws of workspaces) {
      try {
        const cfg = readWorkspaceConfig(ws.repoDir);
        const pricing = { ...BLENDED_PRICING_MAP, ...((cfg.pricing as Record<string, number>) || {}) };
        const jobs = listJobs({ repoDir: ws.repoDir });
        allRawJobs = allRawJobs.concat(jobs as unknown as Array<Record<string, unknown>>);
        for (const j of jobs) {
          const previewReady = existsSync(
            join(config.dataDir, 'previews', ws.id, j.id, 'index.html'),
          );
          const liveRun = orchestrator.getLiveRunMeta(ws.id, j.id);
          const summary = buildJobUsageSummary(
            ws.id,
            j,
            ws.options.modelPro || config.geminiModelPro,
            ws.options.modelFast || config.geminiModelFast,
            liveRun,
          );
          floorTotalCostUsd += summary.totalEstimatedCostUsd;
          floorTotalTokens += summary.totalTokensWithLive;
          const baseTotals = core.usageTotals(j as unknown as Record<string, unknown>, pricing);
          items.push({
            workspaceId: ws.id,
            workspaceName: ws.name,
            recipeId: ws.recipeId,
            options: ws.options,
            inventory: ws.inventory,
            running: orchestrator.isRunning(ws.id, j.id),
            previewReady,
            activeModel: summary.activeModel,
            liveRun,
            totalEstimatedCostUsd: summary.totalEstimatedCostUsd,
            durations: core.stageDurations(j as unknown as Record<string, unknown>),
            totals: {
              tokens: summary.totalTokensWithLive || baseTotals.tokens,
              cost: summary.totalEstimatedCostUsd,
            },
            job: j,
          });
        }
      } catch {
        // skip unreadable workspace
      }
    }

    const baseStats = core.computeStats(allRawJobs, BLENDED_PRICING_MAP);
    res.json({
      stats: {
        ...baseStats,
        tokens: floorTotalTokens || (baseStats.tokens as number) || 0,
        cost: floorTotalCostUsd,
      },
      concurrency: { active: orchestrator.getActiveCount(), max: config.maxConcurrency },
      jobs: items,
    });
  });

  // Get single job detail + files + grill parse + recent events
  app.get('/api/jobs/:workspaceId/:jobId', (req: Request, res: Response) => {
    const ws = getWorkspace(config.dataDir, String(req.params.workspaceId));
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    try {
      const job = getJob({ repoDir: ws.repoDir }, String(req.params.jobId));
      const cfg = readWorkspaceConfig(ws.repoDir);
      const pricing = { ...BLENDED_PRICING_MAP, ...((cfg.pricing as Record<string, number>) || {}) };
      const artifacts = getJobArtifactList(ws.repoDir, job.id);
      const grillName = `grill-${job.specRound}.md`;
      const grillRaw = artifacts.includes(grillName)
        ? readJobArtifact(ws.repoDir, job.id, grillName)
        : null;
      const grillParsed = grillRaw ? core.parseGrill(grillRaw) : null;
      const previewDir = join(config.dataDir, 'previews', ws.id, job.id);
      const previewReady =
        existsSync(join(previewDir, 'index.html')) &&
        readdirSync(previewDir).some((f) => f.endsWith('.wasm'));
      const liveRun = orchestrator.getLiveRunMeta(ws.id, job.id);
      const summary = buildJobUsageSummary(
        ws.id,
        job,
        ws.options.modelPro || config.geminiModelPro,
        ws.options.modelFast || config.geminiModelFast,
        liveRun,
      );

      res.json({
        workspace: ws,
        job,
        running: orchestrator.isRunning(ws.id, job.id),
        previewReady,
        artifacts,
        grill: grillParsed,
        grillRaw,
        activeModel: summary.activeModel,
        liveRun,
        usageBreakdown: summary.breakdown,
        totalEstimatedCostUsd: summary.totalEstimatedCostUsd,
        durations: core.stageDurations(job as unknown as Record<string, unknown>),
        totals: {
          tokens: summary.totalTokensWithLive,
          cost: summary.totalEstimatedCostUsd,
        },
        usageByStage: core.usageByStage(job as unknown as Record<string, unknown>, pricing),
        recentEvents: orchestrator.readRecentEvents(ws.id, job.id, 300),
      });
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  // Read a job artifact file
  app.get('/api/jobs/:workspaceId/:jobId/artifact', (req: Request, res: Response) => {
    const ws = getWorkspace(config.dataDir, String(req.params.workspaceId));
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    const name = String(req.query.name || '');
    const content = readJobArtifact(ws.repoDir, String(req.params.jobId), name);
    if (content === null) {
      res.status(404).json({ error: 'Artifact not found' });
      return;
    }
    res.type('text/plain; charset=utf-8').send(content);
  });

  // Browse source / generated Rust files & git diff inside worktree
  app.get('/api/jobs/:workspaceId/:jobId/files', (req: Request, res: Response) => {
    const ws = getWorkspace(config.dataDir, String(req.params.workspaceId));
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    try {
      const job = getJob({ repoDir: ws.repoDir }, String(req.params.jobId));
      const rootDir = job.worktree && existsSync(job.worktree) ? job.worktree : ws.repoDir;
      const sapFiles = existsSync(join(rootDir, 'sapui5-src'))
        ? listTreeSafe(join(rootDir, 'sapui5-src'))
        : [];
      const rustFiles = existsSync(join(rootDir, 'rust-app'))
        ? listTreeSafe(join(rootDir, 'rust-app'))
        : listTreeSafe(rootDir);

      let diff = '';
      if (job.worktree && existsSync(job.worktree)) {
        try {
          diff = execFileSync(
            'git',
            ['diff', '--no-color', `${job.baseRef}...HEAD`],
            { cwd: job.worktree, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 },
          );
        } catch {
          diff = '';
        }
      }
      res.json({ sapFiles, rustFiles, diff: diff.slice(0, 200_000) });
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  app.get('/api/jobs/:workspaceId/:jobId/file-content', (req: Request, res: Response) => {
    const ws = getWorkspace(config.dataDir, String(req.params.workspaceId));
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    const relPath = String(req.query.path || '');
    const area = String(req.query.area || 'rust');
    const job = getJob({ repoDir: ws.repoDir }, String(req.params.jobId));
    const rootDir = job.worktree && existsSync(job.worktree) ? job.worktree : ws.repoDir;
    const base =
      area === 'sapui5'
        ? join(rootDir, 'sapui5-src')
        : existsSync(join(rootDir, 'rust-app'))
          ? join(rootDir, 'rust-app')
          : rootDir;
    const resolved = resolve(base, relPath);
    if (resolved !== resolve(base) && !resolved.startsWith(resolve(base) + sep)) {
      res.status(403).json({ error: 'Forbidden path' });
      return;
    }
    if (!existsSync(resolved) || statSync(resolved).isDirectory()) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    res.type('text/plain; charset=utf-8').send(readFileSync(resolved, 'utf8').slice(0, 300_000));
  });

  // Start / Resume / Pause / Human actions
  app.post('/api/jobs/:workspaceId/:jobId/start', async (req: Request, res: Response) => {
    try {
      const r = await orchestrator.startJob(
        String(req.params.workspaceId),
        String(req.params.jobId),
      );
      res.json(r);
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/jobs/:workspaceId/:jobId/stop', (req: Request, res: Response) => {
    const stopped = orchestrator.stopJob(
      String(req.params.workspaceId),
      String(req.params.jobId),
    );
    res.json({ stopped });
  });

  app.post('/api/jobs/:workspaceId/:jobId/approve', async (req: Request, res: Response) => {
    const ws = getWorkspace(config.dataDir, String(req.params.workspaceId));
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    try {
      const cliOpts = { repoDir: ws.repoDir, githubToken: config.githubToken || undefined };
      const out = runJobCli(cliOpts, ['approve-human', String(req.params.jobId)]);
      const launch = await orchestrator.startJob(ws.id, String(req.params.jobId));
      const job = getJob(cliOpts, String(req.params.jobId));
      res.json({ ok: true, output: out, job, launch });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/jobs/:workspaceId/:jobId/feedback', async (req: Request, res: Response) => {
    const ws = getWorkspace(config.dataDir, String(req.params.workspaceId));
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    const schema = z.object({
      text: z.string().min(1),
      to: z.enum(['intake', 'design', 'spec', 'build']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Feedback text is required' });
      return;
    }
    try {
      const cliOpts = { repoDir: ws.repoDir, githubToken: config.githubToken || undefined };
      const args = ['feedback', String(req.params.jobId), parsed.data.text];
      if (parsed.data.to) args.push('--to', parsed.data.to);
      const out = runJobCli(cliOpts, args);
      const launch = await orchestrator.startJob(ws.id, String(req.params.jobId));
      const job = getJob(cliOpts, String(req.params.jobId));
      res.json({ ok: true, output: out, job, launch });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  app.post('/api/jobs/:workspaceId/:jobId/reject', (req: Request, res: Response) => {
    const ws = getWorkspace(config.dataDir, String(req.params.workspaceId));
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    const reason = String(req.body?.reason || 'Rejected from Web UI');
    try {
      orchestrator.stopJob(ws.id, String(req.params.jobId));
      const cliOpts = { repoDir: ws.repoDir, githubToken: config.githubToken || undefined };
      const out = runJobCli(cliOpts, ['reject', String(req.params.jobId), '--reason', reason]);
      const job = getJob(cliOpts, String(req.params.jobId));
      res.json({ ok: true, output: out, job });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Download generated Rust app (or workspace output) as .zip
  app.get('/api/jobs/:workspaceId/:jobId/download', (req: Request, res: Response) => {
    const ws = getWorkspace(config.dataDir, String(req.params.workspaceId));
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    try {
      const job = getJob({ repoDir: ws.repoDir }, String(req.params.jobId));
      const srcDir = resolveExportSourceDir(ws, job);
      const archiveName = `${ws.name.replace(/[^a-zA-Z0-9_-]/g, '-')}-${job.id}`;
      streamProjectZip(srcDir, archiveName, res);
    } catch (err) {
      res.status(404).json({ error: (err as Error).message });
    }
  });

  // Export generated Rust app to GitHub (new repo or PR)
  app.post('/api/jobs/:workspaceId/:jobId/export-github', (req: Request, res: Response) => {
    const ws = getWorkspace(config.dataDir, String(req.params.workspaceId));
    if (!ws) {
      res.status(404).json({ error: 'Workspace not found' });
      return;
    }
    const schema = z.object({
      mode: z.enum(['new-repo', 'pr']),
      repoName: z.string().optional(),
      visibility: z.enum(['private', 'public']).optional(),
      targetRepoUrl: z.string().optional(),
      branchName: z.string().optional(),
      token: z.string().optional(),
      prTitle: z.string().optional(),
      prBody: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid export options' });
      return;
    }
    try {
      const job = getJob({ repoDir: ws.repoDir }, String(req.params.jobId));
      const result = exportToGitHub({
        dataDir: config.dataDir,
        ws,
        job,
        mode: parsed.data.mode,
        repoName: parsed.data.repoName,
        visibility: parsed.data.visibility,
        targetRepoUrl: parsed.data.targetRepoUrl,
        branchName: parsed.data.branchName,
        token: parsed.data.token || config.githubToken,
        prTitle: parsed.data.prTitle,
        prBody: parsed.data.prBody,
      });
      res.json({ ok: true, ...result });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // SSE stream (global or per-job)
  app.get('/api/events', (req: Request, res: Response) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');

    const workspaceId = req.query.workspaceId ? String(req.query.workspaceId) : null;
    const jobId = req.query.jobId ? String(req.query.jobId) : null;

    const unsub =
      workspaceId && jobId
        ? orchestrator.subscribeJob(workspaceId, jobId, res)
        : orchestrator.subscribeAll(res);

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 15_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsub();
    });
  });

  // Governance: factory lessons & benchmark scorecard
  app.get('/api/governance', (_req: Request, res: Response) => {
    const lessonsPath = join(config.factoryRepoRoot, 'factory', 'memory', 'lessons.json');
    const scorecardPath = join(config.factoryRepoRoot, 'bench', 'scorecard.json');
    const lessons = existsSync(lessonsPath) ? JSON.parse(readFileSync(lessonsPath, 'utf8')) : [];
    const scorecard = existsSync(scorecardPath)
      ? JSON.parse(readFileSync(scorecardPath, 'utf8'))
      : null;
    res.json({ lessons, scorecard });
  });

  app.post('/api/governance/lessons', (req: Request, res: Response) => {
    const schema = z.object({
      text: z.string().min(5),
      agents: z.array(z.string()).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Lesson text (min 5 chars) is required' });
      return;
    }
    try {
      const agents = parsed.data.agents?.length ? parsed.data.agents.join(',') : 'all';
      const out = runJobCli(
        { repoDir: config.factoryRepoRoot },
        ['lesson', 'add', '--text', parsed.data.text, '--agents', agents],
      );
      const lessonsPath = join(config.factoryRepoRoot, 'factory', 'memory', 'lessons.json');
      const lessons = existsSync(lessonsPath) ? JSON.parse(readFileSync(lessonsPath, 'utf8')) : [];
      res.status(201).json({ ok: true, message: out, lessons });
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
    }
  });

  // Live WASM Preview static server (serves trunk build output with proper application/wasm MIME)
  app.use('/preview/:workspaceId/:jobId', (req: Request, res: Response) => {
    const previewDir = resolve(
      config.dataDir,
      'previews',
      String(req.params.workspaceId),
      String(req.params.jobId),
    );
    if (!existsSync(previewDir)) {
      res.status(404).send('No compiled WASM preview available for this job yet.');
      return;
    }
    const reqPath = (req.path === '/' ? '/index.html' : req.path).replace(/^\/+/, '');
    const candidate = resolve(previewDir, reqPath);
    if (candidate !== previewDir && !candidate.startsWith(previewDir + sep)) {
      res.status(403).send('Forbidden');
      return;
    }
    const target =
      existsSync(candidate) && !statSync(candidate).isDirectory()
        ? candidate
        : join(previewDir, 'index.html');
    if (!existsSync(target)) {
      res.status(404).send('Preview index.html missing');
      return;
    }
    if (extname(target) === '.wasm') {
      res.setHeader('Content-Type', 'application/wasm');
    }
    res.sendFile(target);
  });

  // Collaborative Projects & Living Spec Studio routes (/api/projects*, /api/events/projects/*)
  mountProjectRoutes(app, config, orchestrator);

  // Serve built React SPA if present (useful for standalone single-process local runs)
  if (existsSync(join(config.webDistDir, 'index.html'))) {
    app.use(express.static(config.webDistDir));
    app.get(/^(?!\/api\/|\/preview\/).*/, (_req: Request, res: Response) => {
      res.sendFile(join(config.webDistDir, 'index.html'));
    });
  }

  return { app, config, orchestrator };
}

const isEntrypoint =
  process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname.replace(/^\/([a-zA-Z]:)/, '$1'));

if (isEntrypoint) {
  const { app, config } = await createApp();
  app.listen(config.port, '0.0.0.0', () => {
    console.log(
      `Software Factory Control Plane listening on http://0.0.0.0:${config.port} (Vertex: ${config.gcpProjectId || 'unconfigured'} @ ${config.vertexLocation})`,
    );
  });
}
