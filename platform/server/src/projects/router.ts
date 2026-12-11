import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Express, Request, Response } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import type { ServerConfig } from '../config.js';
import { createLocalJob } from '../factory-cli.js';
import { createWorkspace } from '../ingest.js';
import type { FactoryOrchestrator } from '../orchestrator.js';
import { VERTEX_PRICING } from '../pricing.js';
import {
  buildGreenfieldIssueBody,
  buildGreenfieldIssueTitle,
} from '../recipes/greenfield/prompts.js';
import type { JobLaunchOptions } from '../recipes/types.js';
import { detectMentionedPersona, runAiCommunityTurn } from './ai-participant.js';
import { ProjectEventHub } from './events.js';
import {
  addDecision,
  addMessage,
  addProposal,
  createProject,
  exportProjectSpecMarkdown,
  getProject,
  listProjects,
  recordLinkedJob,
  resolveDecision,
  resolveProposal,
  restoreSpecRevision,
  updateProjectMeta,
  updateSpecSection,
  validateProjectId,
  voteDecisionOption,
  voteProposal,
} from './store.js';
import {
  AI_PERSONAS,
  BACKEND_STACKS,
  FRONTEND_STACKS,
  PROJECT_TEMPLATES,
} from './templates.js';
import type { AuthorIdentity, DecisionItem, ProjectStack } from './types.js';

const authorSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(80),
  role: z.string().min(1).max(100),
  kind: z.enum(['human', 'ai']).default('human'),
});

const stackSchema = z.object({
  frontend: z.enum(['react', 'sapui5', 'flutter', 'rust']),
  backend: z.enum(['rust-server', 'abap-rap']),
  rustFrontendFramework: z.enum(['leptos', 'tauri']).optional(),
  notes: z.string().max(4000).optional(),
});

function formatDecisionsMarkdown(decisions: DecisionItem[]): string {
  const lines = ['# Architectural & Domain Decisions', ''];
  if (decisions.length === 0) {
    lines.push('_No recorded decisions yet._');
    return `${lines.join('\n')}\n`;
  }
  for (const d of decisions) {
    lines.push(`## ${d.question}`);
    if (d.context) lines.push('', d.context);
    lines.push('', `- **Status:** ${d.status}`);
    if (d.resolution) {
      lines.push(`- **Resolution:** ${d.resolution}`);
    } else {
      for (const opt of d.options) {
        lines.push(`  - [ ] ${opt.label} (${opt.votes.length} votes)`);
      }
    }
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

function handleProjectError(res: Response, err: unknown): void {
  const msg = (err as Error).message || 'Project operation failed';
  const status = /not found/i.test(msg) ? 404 : /invalid|already|requires/i.test(msg) ? 400 : 500;
  res.status(status).json({ error: msg });
}

export function mountProjectRoutes(
  app: Express,
  config: ServerConfig,
  orchestrator: FactoryOrchestrator,
): ProjectEventHub {
  const hub = new ProjectEventHub();

  // Per-project SSE channel (under /api/events* so Caddy disables buffering automatically)
  app.get('/api/events/projects/:projectId', (req: Request, res: Response) => {
    let projectId: string;
    try {
      projectId = validateProjectId(String(req.params.projectId));
    } catch (err) {
      res.status(400).json({ error: (err as Error).message });
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(': connected\n\n');

    const unsub = hub.subscribeProject(projectId, res);
    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 15_000);

    req.on('close', () => {
      clearInterval(heartbeat);
      unsub();
    });
  });

  // Catalog metadata (stacks, AI personas, templates, pricing)
  app.get('/api/projects/meta', (_req: Request, res: Response) => {
    res.json({
      frontends: FRONTEND_STACKS,
      backends: BACKEND_STACKS,
      personas: AI_PERSONAS,
      templates: Object.values(PROJECT_TEMPLATES).map((t) => ({
        id: t.id,
        name: t.name,
        domain: t.domain,
        tagline: t.tagline,
        defaultStack: t.defaultStack,
        sectionCount: t.sections.length,
        starterDecisionCount: t.starterDecisions.length,
      })),
      pricing: VERTEX_PRICING,
      defaults: {
        modelFast: config.geminiModelFast,
        modelPro: config.geminiModelPro,
      },
    });
  });

  // List all collaborative projects
  app.get('/api/projects', (_req: Request, res: Response) => {
    res.json({ projects: listProjects(config.dataDir) });
  });

  // Create a new collaborative project
  app.post('/api/projects', (req: Request, res: Response) => {
    const schema = z.object({
      name: z.string().min(2).max(120),
      domain: z.string().max(120).optional(),
      summary: z.string().max(5000).default(''),
      templateId: z.enum(['blank', 'sap-s4hana-mro']).default('sap-s4hana-mro'),
      stack: stackSchema.optional(),
      author: authorSchema,
      autoReply: z.boolean().optional().default(false),
      bootstrapWithAi: z.boolean().optional().default(false),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid project payload' });
      return;
    }

    try {
      const project = createProject(config.dataDir, {
        name: parsed.data.name,
        domain: parsed.data.domain,
        summary: parsed.data.summary,
        templateId: parsed.data.templateId,
        stack: parsed.data.stack,
        author: parsed.data.author as AuthorIdentity,
        autoReply: parsed.data.autoReply,
      });

      if (parsed.data.bootstrapWithAi && config.gcpProjectId) {
        void runAiCommunityTurn({
          dataDir: config.dataDir,
          config,
          hub,
          projectId: project.id,
          action: 'bootstrap-spec',
          persona: parsed.data.templateId === 'sap-s4hana-mro' ? 'sap-expert' : 'co-author',
          modelTier: project.aiSettings.modelTier,
        }).catch(() => {});
      }

      res.status(201).json({ project });
    } catch (err) {
      handleProjectError(res, err);
    }
  });

  // Get full project details
  app.get('/api/projects/:projectId', (req: Request, res: Response) => {
    try {
      const project = getProject(config.dataDir, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      res.json({ project });
    } catch (err) {
      handleProjectError(res, err);
    }
  });

  // Update project metadata, stack, status, or AI settings
  app.patch('/api/projects/:projectId', (req: Request, res: Response) => {
    const schema = z.object({
      name: z.string().min(2).max(120).optional(),
      domain: z.string().max(120).optional(),
      summary: z.string().max(5000).optional(),
      status: z.enum(['ideation', 'spec-review', 'ready-to-build', 'building', 'built']).optional(),
      stack: stackSchema.optional(),
      aiSettings: z
        .object({
          autoReply: z.boolean().optional(),
          defaultPersona: z.enum(['co-author', 'sap-expert', 'architect', 'challenger']).optional(),
          modelTier: z.enum(['fast', 'pro']).optional(),
        })
        .optional(),
      actor: authorSchema.optional(),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid patch payload' });
      return;
    }

    try {
      const project = updateProjectMeta(config.dataDir, String(req.params.projectId), {
        ...parsed.data,
        stack: parsed.data.stack as ProjectStack | undefined,
        actor: parsed.data.actor as AuthorIdentity | undefined,
      });
      hub.broadcast(project.id, { type: 'project:updated', payload: { project } });
      res.json({ project });
    } catch (err) {
      handleProjectError(res, err);
    }
  });

  // Edit a spec section directly (records revision)
  app.put('/api/projects/:projectId/sections/:sectionId', (req: Request, res: Response) => {
    const schema = z.object({
      content: z.string(),
      summary: z.string().max(240).default(''),
      author: authorSchema,
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid section payload' });
      return;
    }

    try {
      const project = updateSpecSection(
        config.dataDir,
        String(req.params.projectId),
        String(req.params.sectionId),
        parsed.data.content,
        parsed.data.summary,
        parsed.data.author as AuthorIdentity,
      );
      const section = project.sections.find((s) => s.id === String(req.params.sectionId));
      hub.broadcast(project.id, { type: 'section:updated', payload: { project, section } });
      res.json({ project, section });
    } catch (err) {
      handleProjectError(res, err);
    }
  });

  // Restore an earlier revision
  app.post('/api/projects/:projectId/revisions/:revisionId/restore', (req: Request, res: Response) => {
    const schema = z.object({ author: authorSchema });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Author identity is required' });
      return;
    }
    try {
      const project = restoreSpecRevision(
        config.dataDir,
        String(req.params.projectId),
        String(req.params.revisionId),
        parsed.data.author as AuthorIdentity,
      );
      hub.broadcast(project.id, { type: 'section:updated', payload: { project } });
      res.json({ project });
    } catch (err) {
      handleProjectError(res, err);
    }
  });

  // Create a human spec edit proposal
  app.post('/api/projects/:projectId/proposals', (req: Request, res: Response) => {
    const schema = z.object({
      sectionId: z.string().min(1),
      summary: z.string().min(3).max(200),
      proposedContent: z.string().min(1),
      rationale: z.string().max(2000).default(''),
      author: authorSchema,
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid proposal payload' });
      return;
    }
    try {
      const out = addProposal(config.dataDir, String(req.params.projectId), {
        ...parsed.data,
        author: parsed.data.author as AuthorIdentity,
      });
      hub.broadcast(out.project.id, { type: 'proposal:updated', payload: out });
      res.status(201).json(out);
    } catch (err) {
      handleProjectError(res, err);
    }
  });

  // Toggle upvote on a proposal
  app.post('/api/projects/:projectId/proposals/:proposalId/vote', (req: Request, res: Response) => {
    const schema = z.object({ author: authorSchema });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Author identity is required' });
      return;
    }
    try {
      const out = voteProposal(
        config.dataDir,
        String(req.params.projectId),
        String(req.params.proposalId),
        parsed.data.author as AuthorIdentity,
      );
      hub.broadcast(out.project.id, { type: 'proposal:updated', payload: out });
      res.json(out);
    } catch (err) {
      handleProjectError(res, err);
    }
  });

  // Accept or reject a proposal
  app.post('/api/projects/:projectId/proposals/:proposalId/resolve', (req: Request, res: Response) => {
    const schema = z.object({
      status: z.enum(['accepted', 'rejected']),
      author: authorSchema,
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Status (accepted|rejected) and author are required' });
      return;
    }
    try {
      const out = resolveProposal(
        config.dataDir,
        String(req.params.projectId),
        String(req.params.proposalId),
        parsed.data.status,
        parsed.data.author as AuthorIdentity,
      );
      hub.broadcast(out.project.id, { type: 'proposal:updated', payload: out });
      if (parsed.data.status === 'accepted') {
        hub.broadcast(out.project.id, { type: 'section:updated', payload: { project: out.project } });
      }
      res.json(out);
    } catch (err) {
      handleProjectError(res, err);
    }
  });

  // Raise an open architectural/domain decision
  app.post('/api/projects/:projectId/decisions', (req: Request, res: Response) => {
    const schema = z.object({
      question: z.string().min(5).max(300),
      context: z.string().max(1500).optional(),
      options: z.array(z.string().min(1)).min(2).max(6),
      author: authorSchema,
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid decision payload' });
      return;
    }
    try {
      const out = addDecision(config.dataDir, String(req.params.projectId), {
        ...parsed.data,
        author: parsed.data.author as AuthorIdentity,
      });
      hub.broadcast(out.project.id, { type: 'decision:updated', payload: out });
      res.status(201).json(out);
    } catch (err) {
      handleProjectError(res, err);
    }
  });

  // Vote on a decision option
  app.post('/api/projects/:projectId/decisions/:decisionId/vote', (req: Request, res: Response) => {
    const schema = z.object({
      optionId: z.string().min(1),
      author: authorSchema,
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'optionId and author are required' });
      return;
    }
    try {
      const out = voteDecisionOption(
        config.dataDir,
        String(req.params.projectId),
        String(req.params.decisionId),
        parsed.data.optionId,
        parsed.data.author as AuthorIdentity,
      );
      hub.broadcast(out.project.id, { type: 'decision:updated', payload: out });
      res.json(out);
    } catch (err) {
      handleProjectError(res, err);
    }
  });

  // Resolve a decision
  app.post('/api/projects/:projectId/decisions/:decisionId/resolve', (req: Request, res: Response) => {
    const schema = z.object({
      resolution: z.string().min(2).max(500),
      author: authorSchema,
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'resolution and author are required' });
      return;
    }
    try {
      const out = resolveDecision(
        config.dataDir,
        String(req.params.projectId),
        String(req.params.decisionId),
        parsed.data.resolution,
        parsed.data.author as AuthorIdentity,
      );
      hub.broadcast(out.project.id, { type: 'decision:updated', payload: out });
      res.json(out);
    } catch (err) {
      handleProjectError(res, err);
    }
  });

  // Post a community discussion message (auto-triggers Gemini if @mentioned or autoReply is enabled)
  app.post('/api/projects/:projectId/messages', (req: Request, res: Response) => {
    const schema = z.object({
      body: z.string().min(1).max(12000),
      sectionRef: z.string().nullable().optional(),
      author: authorSchema,
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Message body and author required' });
      return;
    }

    try {
      const out = addMessage(config.dataDir, String(req.params.projectId), {
        body: parsed.data.body.trim(),
        sectionRef: parsed.data.sectionRef ?? null,
        author: parsed.data.author as AuthorIdentity,
      });

      hub.broadcast(out.project.id, {
        type: 'message:added',
        payload: { message: out.message, members: out.project.members },
      });

      const mentioned = detectMentionedPersona(parsed.data.body);
      const shouldAutoReply = Boolean(mentioned || out.project.aiSettings.autoReply);

      if (shouldAutoReply && config.gcpProjectId) {
        const persona = mentioned || out.project.aiSettings.defaultPersona || 'co-author';
        void runAiCommunityTurn({
          dataDir: config.dataDir,
          config,
          hub,
          projectId: out.project.id,
          action: persona === 'sap-expert' ? 'sap-expert' : persona === 'challenger' ? 'critique' : 'brainstorm',
          persona,
          sectionId: parsed.data.sectionRef || undefined,
          prompt: `${parsed.data.author.name} (${parsed.data.author.role}) wrote:\n${parsed.data.body}`,
          modelTier: out.project.aiSettings.modelTier,
        }).catch(() => {});
      }

      res.status(201).json({
        message: out.message,
        aiTriggered: Boolean(shouldAutoReply && config.gcpProjectId),
      });
    } catch (err) {
      handleProjectError(res, err);
    }
  });

  // Trigger an explicit AI community turn (Brainstorm, SAP Expert, Critique, Draft Patch)
  app.post('/api/projects/:projectId/ai-assist', async (req: Request, res: Response) => {
    const schema = z.object({
      action: z.enum(['brainstorm', 'sap-expert', 'critique', 'draft-patch', 'bootstrap-spec']),
      persona: z.enum(['co-author', 'sap-expert', 'architect', 'challenger']).optional(),
      sectionId: z.string().optional(),
      prompt: z.string().max(8000).optional(),
      modelTier: z.enum(['fast', 'pro']).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid AI assist payload' });
      return;
    }

    try {
      const result = await runAiCommunityTurn({
        dataDir: config.dataDir,
        config,
        hub,
        projectId: String(req.params.projectId),
        action: parsed.data.action,
        persona: parsed.data.persona,
        sectionId: parsed.data.sectionId,
        prompt: parsed.data.prompt,
        modelTier: parsed.data.modelTier,
      });
      const project = getProject(config.dataDir, String(req.params.projectId));
      res.status(201).json({ ...result, project });
    } catch (err) {
      handleProjectError(res, err);
    }
  });

  // Export compiled Markdown specification
  app.get('/api/projects/:projectId/export.md', (req: Request, res: Response) => {
    try {
      const project = getProject(config.dataDir, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }
      const md = exportProjectSpecMarkdown(project);
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${project.id}-spec.md"`);
      res.send(md);
    } catch (err) {
      handleProjectError(res, err);
    }
  });

  // Launch a Software Factory build job straight from the collaborative spec + chosen stack
  app.post('/api/projects/:projectId/launch-build', async (req: Request, res: Response) => {
    const schema = z.object({
      author: authorSchema,
      stack: stackSchema.optional(),
      modelTier: z.enum(['fast', 'pro']).optional(),
      customInstructions: z.string().max(4000).optional(),
      planReview: z.enum(['high-pain', 'always', 'never']).optional().default('high-pain'),
      specReview: z.boolean().optional().default(true),
      autoMerge: z.boolean().optional().default(false),
      autoStart: z.boolean().optional().default(true),
    });

    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid build launch payload' });
      return;
    }

    const stagingDir = join(config.dataDir, 'staging', `prj-${uuidv4().slice(0, 8)}`);
    try {
      let project = getProject(config.dataDir, String(req.params.projectId));
      if (!project) {
        res.status(404).json({ error: 'Project not found' });
        return;
      }

      if (parsed.data.stack) {
        project = updateProjectMeta(config.dataDir, project.id, {
          stack: parsed.data.stack as ProjectStack,
          actor: parsed.data.author as AuthorIdentity,
        });
      }

      mkdirSync(stagingDir, { recursive: true });
      const specMd = exportProjectSpecMarkdown(project);
      const decisionsMd = formatDecisionsMarkdown(project.decisions);
      writeFileSync(join(stagingDir, 'COLLABORATIVE_SPEC.md'), specMd, 'utf8');
      writeFileSync(join(stagingDir, 'DECISIONS.md'), decisionsMd, 'utf8');
      writeFileSync(
        join(stagingDir, 'README.md'),
        `# ${project.name}\n\nGenerated from Collaborative Spec Studio (\`${project.id}\`).\n\n- **Frontend:** ${project.stack.frontend}\n- **Backend:** ${project.stack.backend}\n- See \`COLLABORATIVE_SPEC.md\` and \`DECISIONS.md\` for full requirements.\n`,
        'utf8',
      );

      const useFast = parsed.data.modelTier === 'fast';
      const options: JobLaunchOptions = {
        recipeId: 'collaborative-greenfield',
        rustTarget: project.stack.rustFrontendFramework === 'tauri' ? 'native-desktop' : 'wasm-spa',
        rustFramework: project.stack.rustFrontendFramework === 'tauri' ? 'tauri' : 'leptos',
        odataMode: 'mock-and-proxy',
        greenfieldStack: project.stack,
        customInstructions: parsed.data.customInstructions,
        planReview: parsed.data.planReview,
        specReview: parsed.data.specReview,
        autoMerge: parsed.data.autoMerge,
        modelFast: config.geminiModelFast,
        modelPro: useFast ? config.geminiModelFast : config.geminiModelPro,
      };

      const ws = await createWorkspace({
        dataDir: config.dataDir,
        factoryRepoRoot: config.factoryRepoRoot,
        name: project.name,
        sourceType: 'greenfield',
        stagedDir: stagingDir,
        options,
        inventory: null,
      });

      const job = createLocalJob(
        { repoDir: ws.repoDir, githubToken: config.githubToken || undefined },
        buildGreenfieldIssueTitle(project),
        buildGreenfieldIssueBody(project),
      );

      const snapshotVersion = project.sections.reduce((acc, s) => acc + s.version, 0);
      project = recordLinkedJob(config.dataDir, project.id, {
        workspaceId: ws.id,
        jobId: job.id,
        launchedAt: new Date().toISOString(),
        launchedBy: parsed.data.author as AuthorIdentity,
        specSnapshotVersion: snapshotVersion,
        stack: project.stack,
      });

      let launch: { started: boolean; reason?: string } = { started: false, reason: 'autoStart=false' };
      if (parsed.data.autoStart) {
        launch = await orchestrator.startJob(ws.id, job.id);
      }

      hub.broadcast(project.id, {
        type: 'job:launched',
        payload: { workspaceId: ws.id, jobId: job.id, project },
      });

      res.status(201).json({ workspace: ws, job, launch, project });
    } catch (err) {
      handleProjectError(res, err);
    } finally {
      rmSync(stagingDir, { recursive: true, force: true });
    }
  });

  return hub;
}
