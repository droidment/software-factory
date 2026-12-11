import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { BACKEND_STACKS, FRONTEND_STACKS, PROJECT_TEMPLATES, SYSTEM_AI_AUTHOR } from './templates.js';
import type {
  AiSettings,
  AuthorIdentity,
  DecisionItem,
  DiscussionMessage,
  LinkedBuildJob,
  ProjectRecord,
  ProjectStack,
  ProjectStatus,
  ProjectSummary,
  SpecProposal,
  SpecRevision,
} from './types.js';

const MAX_REVISIONS = 150;

export function validateProjectId(projectId: string): string {
  const clean = projectId.trim();
  if (!/^[a-z0-9][a-z0-9-]{1,80}$/.test(clean)) {
    throw new Error(`Invalid project id: ${projectId}`);
  }
  return clean;
}

function slugifyName(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 44) || 'project'
  );
}

function projectsRoot(dataDir: string): string {
  return join(dataDir, 'projects');
}

function projectFilePath(dataDir: string, projectId: string): string {
  const safeId = validateProjectId(projectId);
  return join(projectsRoot(dataDir), safeId, 'project.json');
}

function saveProject(dataDir: string, project: ProjectRecord): ProjectRecord {
  const safeId = validateProjectId(project.id);
  const dir = join(projectsRoot(dataDir), safeId);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'project.json');
  const tmp = join(dir, `project.${process.pid}.${Date.now()}.tmp`);
  writeFileSync(tmp, `${JSON.stringify(project, null, 2)}\n`, 'utf8');
  renameSync(tmp, file);
  return project;
}

function ensureMember(project: ProjectRecord, author: AuthorIdentity): void {
  if (author.kind !== 'human') return;
  const idx = project.members.findIndex((m) => m.id === author.id);
  if (idx === -1) {
    project.members.push({ ...author });
  } else {
    project.members[idx] = { ...author };
  }
}

export function summarizeProject(p: ProjectRecord): ProjectSummary {
  return {
    id: p.id,
    name: p.name,
    domain: p.domain,
    summary: p.summary,
    templateId: p.templateId,
    status: p.status,
    stack: p.stack,
    memberCount: p.members.filter((m) => m.kind === 'human').length,
    sectionCount: p.sections.length,
    openProposalCount: p.proposals.filter((pr) => pr.status === 'open').length,
    openDecisionCount: p.decisions.filter((d) => d.status === 'open').length,
    messageCount: p.messages.length,
    linkedJobCount: p.linkedJobs.length,
    aiUsage: p.aiUsage,
    createdAt: p.createdAt,
    updatedAt: p.updatedAt,
  };
}

export function listProjects(dataDir: string): ProjectSummary[] {
  const root = projectsRoot(dataDir);
  if (!existsSync(root)) return [];
  const results: ProjectSummary[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = join(root, entry.name, 'project.json');
    if (!existsSync(file)) continue;
    try {
      const rec = JSON.parse(readFileSync(file, 'utf8')) as ProjectRecord;
      results.push(summarizeProject(rec));
    } catch {
      // skip corrupt record
    }
  }
  return results.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function getProject(dataDir: string, projectId: string): ProjectRecord | null {
  const file = projectFilePath(dataDir, projectId);
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8')) as ProjectRecord;
}

function requireProject(dataDir: string, projectId: string): ProjectRecord {
  const p = getProject(dataDir, projectId);
  if (!p) throw new Error(`Project not found: ${projectId}`);
  return p;
}

export function createProject(
  dataDir: string,
  input: {
    name: string;
    domain?: string;
    summary: string;
    templateId: 'blank' | 'sap-s4hana-mro';
    stack?: Partial<ProjectStack>;
    author: AuthorIdentity;
    autoReply?: boolean;
  },
): ProjectRecord {
  const tpl = PROJECT_TEMPLATES[input.templateId] || PROJECT_TEMPLATES.blank;
  const now = new Date().toISOString();
  const id = `${slugifyName(input.name)}-${uuidv4().slice(0, 6)}`;
  const stack: ProjectStack = {
    frontend: input.stack?.frontend || tpl.defaultStack.frontend,
    backend: input.stack?.backend || tpl.defaultStack.backend,
    rustFrontendFramework: input.stack?.rustFrontendFramework,
    notes: input.stack?.notes,
  };

  const sections = tpl.sections.map((s, idx) => ({
    id: s.id,
    title: s.title,
    order: idx + 1,
    content: s.content,
    updatedAt: now,
    updatedBy: input.author,
    version: 1,
  }));

  const revisions: SpecRevision[] = sections.map((s) => ({
    id: `rev-${uuidv4().slice(0, 8)}`,
    sectionId: s.id,
    version: 1,
    content: s.content,
    summary: `Initialized from ${tpl.name}`,
    author: input.author,
    createdAt: now,
  }));

  const decisions: DecisionItem[] = tpl.starterDecisions.map((d) => ({
    id: `dec-${uuidv4().slice(0, 8)}`,
    question: d.question,
    context: d.context,
    options: d.options.map((label, i) => ({
      id: `opt-${i + 1}-${uuidv4().slice(0, 4)}`,
      label,
      votes: [],
    })),
    status: 'open',
    author: SYSTEM_AI_AUTHOR,
    createdAt: now,
  }));

  const feLabel = FRONTEND_STACKS.find((f) => f.id === stack.frontend)?.label || stack.frontend;
  const beLabel = BACKEND_STACKS.find((b) => b.id === stack.backend)?.label || stack.backend;

  const welcomeMessage: DiscussionMessage = {
    id: `msg-${uuidv4().slice(0, 8)}`,
    author: SYSTEM_AI_AUTHOR,
    body: [
      `Welcome to **${input.name}**! I'm ready to collaborate with your team on this specification.`,
      `- **Selected Stack:** ${feLabel} + ${beLabel}`,
      `- **Domain:** ${input.domain?.trim() || tpl.domain}`,
      '',
      `Share domain requirements, tag \`@sap-expert\`, \`@architect\`, \`@challenger\`, or \`@ai\` in chat, or use the quick actions above so I can propose concrete spec patches and architecture options.`,
    ].join('\n'),
    createdAt: now,
  };

  const project: ProjectRecord = {
    id,
    name: input.name.trim(),
    domain: input.domain?.trim() || tpl.domain,
    summary: input.summary.trim(),
    templateId: tpl.id,
    status: 'ideation',
    stack,
    aiSettings: {
      autoReply: Boolean(input.autoReply),
      defaultPersona: input.templateId === 'sap-s4hana-mro' ? 'sap-expert' : 'co-author',
      modelTier: 'pro',
    },
    aiUsage: {
      calls: 0,
      tokens: 0,
      promptTokens: 0,
      outputTokens: 0,
      cachedTokens: 0,
      estimatedCostUsd: 0,
    },
    members: [input.author],
    sections,
    revisions,
    proposals: [],
    decisions,
    messages: [welcomeMessage],
    linkedJobs: [],
    createdAt: now,
    updatedAt: now,
  };

  return saveProject(dataDir, project);
}

export function updateProjectMeta(
  dataDir: string,
  projectId: string,
  patch: {
    name?: string;
    domain?: string;
    summary?: string;
    status?: ProjectStatus;
    stack?: ProjectStack;
    aiSettings?: Partial<AiSettings>;
    actor?: AuthorIdentity;
  },
): ProjectRecord {
  const project = requireProject(dataDir, projectId);
  if (patch.name !== undefined) project.name = patch.name.trim();
  if (patch.domain !== undefined) project.domain = patch.domain.trim();
  if (patch.summary !== undefined) project.summary = patch.summary.trim();
  if (patch.status !== undefined) project.status = patch.status;
  if (patch.stack !== undefined) project.stack = patch.stack;
  if (patch.aiSettings !== undefined) {
    project.aiSettings = { ...project.aiSettings, ...patch.aiSettings };
  }
  if (patch.actor) ensureMember(project, patch.actor);
  project.updatedAt = new Date().toISOString();
  return saveProject(dataDir, project);
}

export function updateSpecSection(
  dataDir: string,
  projectId: string,
  sectionId: string,
  content: string,
  summary: string,
  author: AuthorIdentity,
): ProjectRecord {
  const project = requireProject(dataDir, projectId);
  const section = project.sections.find((s) => s.id === sectionId);
  if (!section) throw new Error(`Spec section not found: ${sectionId}`);

  const now = new Date().toISOString();
  section.content = content;
  section.version += 1;
  section.updatedAt = now;
  section.updatedBy = author;

  const rev: SpecRevision = {
    id: `rev-${uuidv4().slice(0, 8)}`,
    sectionId: section.id,
    version: section.version,
    content,
    summary: summary.trim() || `Updated ${section.title}`,
    author,
    createdAt: now,
  };
  project.revisions.push(rev);
  if (project.revisions.length > MAX_REVISIONS) {
    project.revisions = project.revisions.slice(-MAX_REVISIONS);
  }

  ensureMember(project, author);
  project.updatedAt = now;
  return saveProject(dataDir, project);
}

export function restoreSpecRevision(
  dataDir: string,
  projectId: string,
  revisionId: string,
  author: AuthorIdentity,
): ProjectRecord {
  const project = requireProject(dataDir, projectId);
  const target = project.revisions.find((r) => r.id === revisionId);
  if (!target) throw new Error(`Revision not found: ${revisionId}`);

  return updateSpecSection(
    dataDir,
    projectId,
    target.sectionId,
    target.content,
    `Restored v${target.version} (${target.summary})`,
    author,
  );
}

export function addProposal(
  dataDir: string,
  projectId: string,
  input: {
    sectionId: string;
    summary: string;
    proposedContent: string;
    rationale: string;
    author: AuthorIdentity;
  },
): { project: ProjectRecord; proposal: SpecProposal } {
  const project = requireProject(dataDir, projectId);
  const section = project.sections.find((s) => s.id === input.sectionId);
  if (!section) throw new Error(`Target spec section not found: ${input.sectionId}`);

  const now = new Date().toISOString();
  const proposal: SpecProposal = {
    id: `prop-${uuidv4().slice(0, 8)}`,
    sectionId: section.id,
    sectionTitle: section.title,
    summary: input.summary.trim(),
    proposedContent: input.proposedContent,
    rationale: input.rationale.trim(),
    author: input.author,
    status: 'open',
    votes: input.author.kind === 'human' ? [input.author.id] : [],
    createdAt: now,
  };

  project.proposals.unshift(proposal);
  ensureMember(project, input.author);
  project.updatedAt = now;
  saveProject(dataDir, project);
  return { project, proposal };
}

export function voteProposal(
  dataDir: string,
  projectId: string,
  proposalId: string,
  voter: AuthorIdentity,
): { project: ProjectRecord; proposal: SpecProposal } {
  const project = requireProject(dataDir, projectId);
  const proposal = project.proposals.find((p) => p.id === proposalId);
  if (!proposal) throw new Error(`Proposal not found: ${proposalId}`);

  const idx = proposal.votes.indexOf(voter.id);
  if (idx === -1) proposal.votes.push(voter.id);
  else proposal.votes.splice(idx, 1);

  ensureMember(project, voter);
  project.updatedAt = new Date().toISOString();
  saveProject(dataDir, project);
  return { project, proposal };
}

export function resolveProposal(
  dataDir: string,
  projectId: string,
  proposalId: string,
  status: 'accepted' | 'rejected',
  actor: AuthorIdentity,
): { project: ProjectRecord; proposal: SpecProposal } {
  const project = requireProject(dataDir, projectId);
  const proposal = project.proposals.find((p) => p.id === proposalId);
  if (!proposal) throw new Error(`Proposal not found: ${proposalId}`);
  if (proposal.status !== 'open') {
    throw new Error(`Proposal is already ${proposal.status}`);
  }

  const now = new Date().toISOString();
  proposal.status = status;
  proposal.resolvedAt = now;
  proposal.resolvedBy = actor;
  ensureMember(project, actor);

  if (status === 'accepted') {
    const section = project.sections.find((s) => s.id === proposal.sectionId);
    if (!section) throw new Error(`Spec section not found: ${proposal.sectionId}`);
    section.content = proposal.proposedContent;
    section.version += 1;
    section.updatedAt = now;
    section.updatedBy = actor;

    project.revisions.push({
      id: `rev-${uuidv4().slice(0, 8)}`,
      sectionId: section.id,
      version: section.version,
      content: proposal.proposedContent,
      summary: `Accepted proposal from ${proposal.author.name}: ${proposal.summary}`,
      author: actor,
      createdAt: now,
    });
    if (project.revisions.length > MAX_REVISIONS) {
      project.revisions = project.revisions.slice(-MAX_REVISIONS);
    }
  }

  project.updatedAt = now;
  saveProject(dataDir, project);
  return { project, proposal };
}

export function addDecision(
  dataDir: string,
  projectId: string,
  input: {
    question: string;
    context?: string;
    options: string[];
    author: AuthorIdentity;
  },
): { project: ProjectRecord; decision: DecisionItem } {
  const project = requireProject(dataDir, projectId);
  const now = new Date().toISOString();
  const cleanOptions = input.options.map((o) => o.trim()).filter(Boolean);
  if (cleanOptions.length < 2) {
    throw new Error('A decision requires at least 2 options');
  }

  const decision: DecisionItem = {
    id: `dec-${uuidv4().slice(0, 8)}`,
    question: input.question.trim(),
    context: input.context?.trim() || undefined,
    options: cleanOptions.map((label, i) => ({
      id: `opt-${i + 1}-${uuidv4().slice(0, 4)}`,
      label,
      votes: [],
    })),
    status: 'open',
    author: input.author,
    createdAt: now,
  };

  project.decisions.unshift(decision);
  ensureMember(project, input.author);
  project.updatedAt = now;
  saveProject(dataDir, project);
  return { project, decision };
}

export function voteDecisionOption(
  dataDir: string,
  projectId: string,
  decisionId: string,
  optionId: string,
  voter: AuthorIdentity,
): { project: ProjectRecord; decision: DecisionItem } {
  const project = requireProject(dataDir, projectId);
  const decision = project.decisions.find((d) => d.id === decisionId);
  if (!decision) throw new Error(`Decision not found: ${decisionId}`);
  const targetOpt = decision.options.find((o) => o.id === optionId);
  if (!targetOpt) throw new Error(`Option not found: ${optionId}`);

  const alreadySelected = targetOpt.votes.includes(voter.id);
  for (const opt of decision.options) {
    opt.votes = opt.votes.filter((v) => v !== voter.id);
  }
  if (!alreadySelected) {
    targetOpt.votes.push(voter.id);
  }

  ensureMember(project, voter);
  project.updatedAt = new Date().toISOString();
  saveProject(dataDir, project);
  return { project, decision };
}

export function resolveDecision(
  dataDir: string,
  projectId: string,
  decisionId: string,
  resolution: string,
  actor: AuthorIdentity,
): { project: ProjectRecord; decision: DecisionItem } {
  const project = requireProject(dataDir, projectId);
  const decision = project.decisions.find((d) => d.id === decisionId);
  if (!decision) throw new Error(`Decision not found: ${decisionId}`);

  const now = new Date().toISOString();
  decision.status = 'resolved';
  decision.resolution = resolution.trim();
  decision.resolvedAt = now;
  ensureMember(project, actor);
  project.updatedAt = now;
  saveProject(dataDir, project);
  return { project, decision };
}

export function addMessage(
  dataDir: string,
  projectId: string,
  input: {
    author: AuthorIdentity;
    body: string;
    sectionRef?: string | null;
    proposalId?: string | null;
    decisionId?: string | null;
    model?: string;
    tokens?: number;
    promptTokens?: number;
    outputTokens?: number;
    cachedTokens?: number;
    estimatedCostUsd?: number;
  },
): { project: ProjectRecord; message: DiscussionMessage } {
  const project = requireProject(dataDir, projectId);
  const now = new Date().toISOString();
  const message: DiscussionMessage = {
    id: `msg-${uuidv4().slice(0, 8)}`,
    author: input.author,
    body: input.body,
    sectionRef: input.sectionRef ?? null,
    proposalId: input.proposalId ?? null,
    decisionId: input.decisionId ?? null,
    model: input.model,
    tokens: input.tokens,
    promptTokens: input.promptTokens,
    outputTokens: input.outputTokens,
    cachedTokens: input.cachedTokens,
    estimatedCostUsd: input.estimatedCostUsd,
    createdAt: now,
  };

  project.messages.push(message);
  ensureMember(project, input.author);

  if (input.author.kind === 'ai' && (input.tokens || input.estimatedCostUsd)) {
    project.aiUsage.calls += 1;
    project.aiUsage.tokens += input.tokens || 0;
    project.aiUsage.promptTokens += input.promptTokens || 0;
    project.aiUsage.outputTokens += input.outputTokens || 0;
    project.aiUsage.cachedTokens += input.cachedTokens || 0;
    project.aiUsage.estimatedCostUsd = Number(
      (project.aiUsage.estimatedCostUsd + (input.estimatedCostUsd || 0)).toFixed(6),
    );
  }

  project.updatedAt = now;
  saveProject(dataDir, project);
  return { project, message };
}

export function recordLinkedJob(
  dataDir: string,
  projectId: string,
  link: LinkedBuildJob,
): ProjectRecord {
  const project = requireProject(dataDir, projectId);
  project.linkedJobs.unshift(link);
  project.status = 'building';
  ensureMember(project, link.launchedBy);
  project.updatedAt = new Date().toISOString();
  return saveProject(dataDir, project);
}

export function exportProjectSpecMarkdown(project: ProjectRecord): string {
  const feLabel = FRONTEND_STACKS.find((f) => f.id === project.stack.frontend)?.label || project.stack.frontend;
  const beLabel = BACKEND_STACKS.find((b) => b.id === project.stack.backend)?.label || project.stack.backend;
  const totalSectionVersion = project.sections.reduce((acc, s) => acc + s.version, 0);

  const lines: string[] = [
    `# ${project.name}`,
    '',
    `- **Project ID:** \`${project.id}\``,
    `- **Domain:** ${project.domain}`,
    `- **Status:** ${project.status}`,
    `- **Frontend Stack:** ${feLabel}${project.stack.rustFrontendFramework ? ` (${project.stack.rustFrontendFramework})` : ''}`,
    `- **Backend Stack:** ${beLabel}`,
    `- **Cumulative Spec Version:** v${totalSectionVersion}`,
    `- **Contributors:** ${project.members.filter((m) => m.kind === 'human').map((m) => `${m.name} (${m.role})`).join(', ') || 'Community'} + Gemini AI`,
    '',
    '## Executive Summary',
    '',
    project.summary || '_No summary provided._',
    '',
  ];

  if (project.stack.notes?.trim()) {
    lines.push('## Stack & Implementation Notes', '', project.stack.notes.trim(), '');
  }

  const ordered = [...project.sections].sort((a, b) => a.order - b.order);
  for (const sec of ordered) {
    lines.push(`## ${sec.title}`, '', `<!-- section:${sec.id} v${sec.version} updatedBy:${sec.updatedBy.name} -->`, '', sec.content.trim(), '');
  }

  if (project.decisions.length > 0) {
    lines.push('## Architectural & Domain Decisions', '');
    for (const d of project.decisions) {
      lines.push(`### ${d.question}`);
      if (d.context) lines.push(`> ${d.context}`);
      lines.push(`- **Status:** ${d.status.toUpperCase()}`);
      if (d.resolution) {
        lines.push(`- **Resolution:** ${d.resolution}`);
      } else {
        for (const opt of d.options) {
          lines.push(`  - [ ] ${opt.label} (${opt.votes.length} votes)`);
        }
      }
      lines.push('');
    }
  }

  return `${lines.join('\n')}\n`;
}
