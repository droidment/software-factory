import type {
  AiAssistAction,
  AiPersonaId,
  AiSettings,
  AuthorIdentity,
  DecisionItem,
  DiscussionMessage,
  HealthResponse,
  JobDetailResponse,
  JobLaunchOptions,
  JobListItem,
  ModelPriceRate,
  ProjectRecord,
  ProjectStack,
  ProjectStatus,
  ProjectSummary,
  ProjectsMetaResponse,
  RecipeDefinition,
  RustTargetMeta,
  SapUi5Inventory,
  SpecProposal,
  SpecSection,
} from './types';

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    let msg = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) msg = data.error;
    } catch {
      msg = await res.text();
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

export const api = {
  getHealth: () => apiJson<HealthResponse>('/api/health'),

  getRecipes: () =>
    apiJson<{
      recipes: RecipeDefinition[];
      rustTargets: RustTargetMeta[];
      pricing?: Record<string, ModelPriceRate>;
      defaults: { modelFast: string; modelPro: string; vertexLocation: string };
    }>('/api/recipes'),

  analyzeZip: async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return apiJson<{ stagingId: string; sourceName: string; inventory: SapUi5Inventory }>(
      '/api/analyze/zip',
      { method: 'POST', body: form },
    );
  },

  analyzeGit: (payload: { repoUrl: string; branch?: string; token?: string }) =>
    apiJson<{ stagingId: string; sourceName: string; inventory: SapUi5Inventory }>(
      '/api/analyze/git',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    ),

  createJob: (payload: {
    stagingId: string;
    name: string;
    sourceType: 'zip' | 'git';
    repoUrl?: string;
    branch?: string;
    title?: string;
    description?: string;
    autoStart?: boolean;
    options: JobLaunchOptions;
  }) =>
    apiJson<{ workspace: { id: string }; job: { id: string } }>('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  listJobs: () =>
    apiJson<{
      stats: {
        total: number;
        merged: number;
        autoMerged: number;
        humanMerged: number;
        reworkRounds: number;
        gateFailures: number;
        tokens: number;
        cost: number | null;
      };
      concurrency: { active: number; max: number };
      jobs: JobListItem[];
    }>('/api/jobs'),

  getJob: (workspaceId: string, jobId: string) =>
    apiJson<JobDetailResponse>(`/api/jobs/${encodeURIComponent(workspaceId)}/${encodeURIComponent(jobId)}`),

  getArtifact: async (workspaceId: string, jobId: string, name: string) => {
    const res = await fetch(
      `/api/jobs/${encodeURIComponent(workspaceId)}/${encodeURIComponent(jobId)}/artifact?name=${encodeURIComponent(name)}`,
    );
    if (!res.ok) throw new Error('Failed to load artifact');
    return res.text();
  },

  getFiles: (workspaceId: string, jobId: string) =>
    apiJson<{ sapFiles: string[]; rustFiles: string[]; diff: string }>(
      `/api/jobs/${encodeURIComponent(workspaceId)}/${encodeURIComponent(jobId)}/files`,
    ),

  getFileContent: async (
    workspaceId: string,
    jobId: string,
    area: 'sapui5' | 'rust',
    path: string,
  ) => {
    const res = await fetch(
      `/api/jobs/${encodeURIComponent(workspaceId)}/${encodeURIComponent(jobId)}/file-content?area=${area}&path=${encodeURIComponent(path)}`,
    );
    if (!res.ok) throw new Error('Failed to read file');
    return res.text();
  },

  startJob: (workspaceId: string, jobId: string) =>
    apiJson<{ started: boolean; reason?: string }>(
      `/api/jobs/${encodeURIComponent(workspaceId)}/${encodeURIComponent(jobId)}/start`,
      { method: 'POST' },
    ),

  stopJob: (workspaceId: string, jobId: string) =>
    apiJson<{ stopped: boolean }>(
      `/api/jobs/${encodeURIComponent(workspaceId)}/${encodeURIComponent(jobId)}/stop`,
      { method: 'POST' },
    ),

  approveHuman: (workspaceId: string, jobId: string) =>
    apiJson<{ ok: boolean }>(
      `/api/jobs/${encodeURIComponent(workspaceId)}/${encodeURIComponent(jobId)}/approve`,
      { method: 'POST' },
    ),

  sendFeedback: (workspaceId: string, jobId: string, text: string, to?: string) =>
    apiJson<{ ok: boolean }>(
      `/api/jobs/${encodeURIComponent(workspaceId)}/${encodeURIComponent(jobId)}/feedback`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, to }),
      },
    ),

  rejectJob: (workspaceId: string, jobId: string, reason: string) =>
    apiJson<{ ok: boolean }>(
      `/api/jobs/${encodeURIComponent(workspaceId)}/${encodeURIComponent(jobId)}/reject`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      },
    ),

  exportGitHub: (
    workspaceId: string,
    jobId: string,
    payload: {
      mode: 'new-repo' | 'pr';
      repoName?: string;
      visibility?: 'private' | 'public';
      targetRepoUrl?: string;
      branchName?: string;
      token?: string;
      prTitle?: string;
      prBody?: string;
    },
  ) =>
    apiJson<{ ok: boolean; url: string; mode: string }>(
      `/api/jobs/${encodeURIComponent(workspaceId)}/${encodeURIComponent(jobId)}/export-github`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    ),

  getGovernance: () =>
    apiJson<{
      lessons: Array<{
        id: string;
        text: string;
        seen: number;
        agents: string[];
        types: string[];
        surfaces: string[];
      }>;
      scorecard: {
        detection?: { detected: number; planted: number; rate: number };
        falsePositives?: { fired: number; clean: number; rate: number };
        byClass?: Record<
          string,
          { detected: number; planted: number; fired: number; clean: number }
        >;
      } | null;
    }>('/api/governance'),

  addLesson: (text: string, agents: string[]) =>
    apiJson<{ ok: boolean; message: string }>('/api/governance/lessons', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, agents }),
    }),

  getProjectsMeta: () => apiJson<ProjectsMetaResponse>('/api/projects/meta'),

  listProjects: () => apiJson<{ projects: ProjectSummary[] }>('/api/projects'),

  createProject: (payload: {
    name: string;
    domain?: string;
    summary: string;
    templateId: 'blank' | 'sap-s4hana-mro';
    stack?: ProjectStack;
    author: AuthorIdentity;
    autoReply?: boolean;
    bootstrapWithAi?: boolean;
  }) =>
    apiJson<{ project: ProjectRecord }>('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  getProject: (projectId: string) =>
    apiJson<{ project: ProjectRecord }>(`/api/projects/${encodeURIComponent(projectId)}`),

  patchProject: (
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
  ) =>
    apiJson<{ project: ProjectRecord }>(`/api/projects/${encodeURIComponent(projectId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),

  updateSpecSection: (
    projectId: string,
    sectionId: string,
    payload: { content: string; summary: string; author: AuthorIdentity },
  ) =>
    apiJson<{ project: ProjectRecord; section: SpecSection }>(
      `/api/projects/${encodeURIComponent(projectId)}/sections/${encodeURIComponent(sectionId)}`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    ),

  restoreRevision: (projectId: string, revisionId: string, author: AuthorIdentity) =>
    apiJson<{ project: ProjectRecord }>(
      `/api/projects/${encodeURIComponent(projectId)}/revisions/${encodeURIComponent(revisionId)}/restore`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ author }),
      },
    ),

  addProposal: (
    projectId: string,
    payload: {
      sectionId: string;
      summary: string;
      proposedContent: string;
      rationale: string;
      author: AuthorIdentity;
    },
  ) =>
    apiJson<{ project: ProjectRecord; proposal: SpecProposal }>(
      `/api/projects/${encodeURIComponent(projectId)}/proposals`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    ),

  voteProposal: (projectId: string, proposalId: string, author: AuthorIdentity) =>
    apiJson<{ project: ProjectRecord; proposal: SpecProposal }>(
      `/api/projects/${encodeURIComponent(projectId)}/proposals/${encodeURIComponent(proposalId)}/vote`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ author }),
      },
    ),

  resolveProposal: (
    projectId: string,
    proposalId: string,
    status: 'accepted' | 'rejected',
    author: AuthorIdentity,
  ) =>
    apiJson<{ project: ProjectRecord; proposal: SpecProposal }>(
      `/api/projects/${encodeURIComponent(projectId)}/proposals/${encodeURIComponent(proposalId)}/resolve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, author }),
      },
    ),

  addDecision: (
    projectId: string,
    payload: { question: string; context?: string; options: string[]; author: AuthorIdentity },
  ) =>
    apiJson<{ project: ProjectRecord; decision: DecisionItem }>(
      `/api/projects/${encodeURIComponent(projectId)}/decisions`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    ),

  voteDecisionOption: (
    projectId: string,
    decisionId: string,
    optionId: string,
    author: AuthorIdentity,
  ) =>
    apiJson<{ project: ProjectRecord; decision: DecisionItem }>(
      `/api/projects/${encodeURIComponent(projectId)}/decisions/${encodeURIComponent(decisionId)}/vote`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ optionId, author }),
      },
    ),

  resolveDecision: (
    projectId: string,
    decisionId: string,
    resolution: string,
    author: AuthorIdentity,
  ) =>
    apiJson<{ project: ProjectRecord; decision: DecisionItem }>(
      `/api/projects/${encodeURIComponent(projectId)}/decisions/${encodeURIComponent(decisionId)}/resolve`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resolution, author }),
      },
    ),

  postMessage: (
    projectId: string,
    payload: { body: string; sectionRef?: string | null; author: AuthorIdentity },
  ) =>
    apiJson<{ message: DiscussionMessage; aiTriggered: boolean }>(
      `/api/projects/${encodeURIComponent(projectId)}/messages`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    ),

  aiAssist: (
    projectId: string,
    payload: {
      action: AiAssistAction;
      persona?: AiPersonaId;
      sectionId?: string;
      prompt?: string;
      modelTier?: 'fast' | 'pro';
    },
  ) =>
    apiJson<{ message: DiscussionMessage; proposal?: SpecProposal; project: ProjectRecord }>(
      `/api/projects/${encodeURIComponent(projectId)}/ai-assist`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    ),

  launchProjectBuild: (
    projectId: string,
    payload: {
      author: AuthorIdentity;
      stack?: ProjectStack;
      modelTier?: 'fast' | 'pro';
      customInstructions?: string;
      planReview?: 'high-pain' | 'always' | 'never';
      specReview?: boolean;
      autoMerge?: boolean;
      autoStart?: boolean;
    },
  ) =>
    apiJson<{ workspace: { id: string }; job: { id: string }; project: ProjectRecord }>(
      `/api/projects/${encodeURIComponent(projectId)}/launch-build`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    ),
};

export function formatDurationMs(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}
