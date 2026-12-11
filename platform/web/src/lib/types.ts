export type RecipeId = 'sapui5-to-rust' | 'generic-software' | 'collaborative-greenfield';

export type FrontendStack = 'react' | 'sapui5' | 'flutter' | 'rust';
export type BackendStack = 'rust-server' | 'abap-rap';
export type ProjectStatus = 'ideation' | 'spec-review' | 'ready-to-build' | 'building' | 'built';
export type AiPersonaId = 'co-author' | 'sap-expert' | 'architect' | 'challenger';
export type AiAssistAction = 'brainstorm' | 'sap-expert' | 'critique' | 'draft-patch' | 'bootstrap-spec';

export interface ProjectStack {
  frontend: FrontendStack;
  backend: BackendStack;
  rustFrontendFramework?: 'leptos' | 'tauri';
  notes?: string;
}

export interface AuthorIdentity {
  id: string;
  name: string;
  role: string;
  kind: 'human' | 'ai';
  persona?: AiPersonaId;
}

export interface SpecSection {
  id: string;
  title: string;
  order: number;
  content: string;
  updatedAt: string;
  updatedBy: AuthorIdentity;
  version: number;
}

export interface SpecRevision {
  id: string;
  sectionId: string;
  version: number;
  content: string;
  summary: string;
  author: AuthorIdentity;
  createdAt: string;
}

export interface SpecProposal {
  id: string;
  sectionId: string;
  sectionTitle: string;
  summary: string;
  proposedContent: string;
  rationale: string;
  author: AuthorIdentity;
  status: 'open' | 'accepted' | 'rejected';
  votes: string[];
  createdAt: string;
  resolvedAt?: string;
  resolvedBy?: AuthorIdentity;
}

export interface DecisionOption {
  id: string;
  label: string;
  votes: string[];
}

export interface DecisionItem {
  id: string;
  question: string;
  context?: string;
  options: DecisionOption[];
  status: 'open' | 'resolved';
  resolution?: string;
  author: AuthorIdentity;
  createdAt: string;
  resolvedAt?: string;
}

export interface DiscussionMessage {
  id: string;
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
  createdAt: string;
}

export interface LinkedBuildJob {
  workspaceId: string;
  jobId: string;
  launchedAt: string;
  launchedBy: AuthorIdentity;
  specSnapshotVersion: number;
  stack: ProjectStack;
}

export interface AiSettings {
  autoReply: boolean;
  defaultPersona: AiPersonaId;
  modelTier: 'fast' | 'pro';
}

export interface ProjectAiUsage {
  calls: number;
  tokens: number;
  promptTokens: number;
  outputTokens: number;
  cachedTokens: number;
  estimatedCostUsd: number;
}

export interface ProjectRecord {
  id: string;
  name: string;
  domain: string;
  summary: string;
  templateId: 'blank' | 'sap-s4hana-mro';
  status: ProjectStatus;
  stack: ProjectStack;
  aiSettings: AiSettings;
  aiUsage: ProjectAiUsage;
  members: AuthorIdentity[];
  sections: SpecSection[];
  revisions: SpecRevision[];
  proposals: SpecProposal[];
  decisions: DecisionItem[];
  messages: DiscussionMessage[];
  linkedJobs: LinkedBuildJob[];
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  domain: string;
  summary: string;
  templateId: 'blank' | 'sap-s4hana-mro';
  status: ProjectStatus;
  stack: ProjectStack;
  memberCount: number;
  sectionCount: number;
  openProposalCount: number;
  openDecisionCount: number;
  messageCount: number;
  linkedJobCount: number;
  aiUsage: ProjectAiUsage;
  createdAt: string;
  updatedAt: string;
}

export interface StackOptionMeta<T extends string = string> {
  id: T;
  label: string;
  tagline: string;
  description: string;
  highlights: string[];
}

export interface ProjectsMetaResponse {
  frontends: StackOptionMeta<FrontendStack>[];
  backends: StackOptionMeta<BackendStack>[];
  personas: Array<{
    id: AiPersonaId;
    label: string;
    role: string;
    mention: string;
    description: string;
  }>;
  templates: Array<{
    id: 'blank' | 'sap-s4hana-mro';
    name: string;
    domain: string;
    tagline: string;
    defaultStack: { frontend: FrontendStack; backend: BackendStack };
    sectionCount: number;
    starterDecisionCount: number;
  }>;
  pricing: Record<string, ModelPriceRate>;
  defaults: { modelFast: string; modelPro: string };
}
export type RustTargetId = 'wasm-spa' | 'fullstack-ssr' | 'native-desktop';
export type RustFrameworkId =
  | 'leptos'
  | 'dioxus'
  | 'yew'
  | 'axum-htmx'
  | 'tauri'
  | 'slint'
  | 'iced';
export type ODataMode = 'mock-and-proxy' | 'client-only';

export interface SapUi5Inventory {
  rootPath: string;
  appId: string;
  title: string;
  description: string;
  ui5Version: string | null;
  ui5Libs: string[];
  rootView: string | null;
  views: Array<{
    path: string;
    name: string;
    kind: 'view' | 'fragment';
    controllerName: string | null;
    controls: string[];
    bindings: string[];
    eventHandlers: string[];
  }>;
  controllers: Array<{
    path: string;
    name: string;
    lifecycleHooks: string[];
    handlers: string[];
    usesOData: boolean;
    usesRouter: boolean;
  }>;
  routes: Array<{ name: string; pattern: string; target: string }>;
  dataSources: Array<{
    name: string;
    uri: string;
    type: string;
    odataVersion: string;
    localUri: string | null;
  }>;
  entities: Array<{
    name: string;
    properties: Array<{ name: string; type: string; nullable: boolean }>;
    keys: string[];
  }>;
  i18nLocales: string[];
  i18nKeyCount: number;
  i18nSampleKeys: string[];
  mockDataFiles: string[];
  totalFiles: number;
  complexity: 'low' | 'medium' | 'high';
  warnings: string[];
}

export interface JobLaunchOptions {
  recipeId: RecipeId;
  rustTarget: RustTargetId;
  rustFramework: RustFrameworkId;
  odataMode: ODataMode;
  greenfieldStack?: ProjectStack;
  customInstructions?: string;
  planReview: 'high-pain' | 'always' | 'never';
  specReview: boolean;
  autoMerge: boolean;
  modelFast: string;
  modelPro: string;
}

export interface FactoryJob {
  id: string;
  issue: number | null;
  url: string | null;
  title: string;
  source: string;
  branch: string;
  base: string;
  baseRef: string;
  worktree: string;
  stage: string;
  prevStage: string | null;
  waitingFor: string | null;
  round: number;
  specRound: number;
  risk: string | null;
  pain: string | null;
  surfaces: string[];
  reviewers: Array<{ name: string; model: string }>;
  type: string | null;
  plan: Record<string, unknown> | null;
  learn: string | null;
  verdicts: Record<string, Record<string, { verdict: string; summary: string }>>;
  panels?: Record<string, { reviewers?: string[]; ranges?: Record<string, string> }>;
  gateFailures: number;
  blockedReason?: string | null;
  mergedBy?: string | null;
  usage: Array<{ stage: string; model: string; tokens: number; ms: number | null; at: string }>;
  pr: { number?: number; url?: string } | null;
  createdAt: string;
  updatedAt: string;
  history: Array<{ stage: string; at: string; note?: string }>;
}

export interface ModelPriceRate {
  input: number;
  output: number;
  cacheRead: number;
  blended: number;
}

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

export interface UsageBreakdownItem {
  stage: string;
  model: string;
  tokens: number;
  promptTokens: number | null;
  outputTokens: number | null;
  cachedTokens: number | null;
  costUsd: number;
  ms: number | null;
  at: string;
  inFlight: boolean;
}

export interface JobListItem {
  workspaceId: string;
  workspaceName: string;
  recipeId: RecipeId;
  options: JobLaunchOptions;
  inventory: SapUi5Inventory | null;
  running: boolean;
  previewReady: boolean;
  activeModel: string;
  liveRun: LiveRunMeta | null;
  totalEstimatedCostUsd: number;
  durations: Record<string, number>;
  totals: { tokens: number; cost: number | null };
  job: FactoryJob;
}

export interface HealthResponse {
  ok: boolean;
  vertex: {
    configured: boolean;
    projectId: string | null;
    location: string;
    modelFast: string;
    modelPro: string;
  };
  concurrency: {
    active: number;
    max: number;
    runningKeys: string[];
  };
  tools: Record<string, { installed: boolean; version: string | null }>;
}

export interface RecipeDefinition {
  id: RecipeId;
  name: string;
  tagline: string;
  description: string;
  featured: boolean;
  supportedTargets: RustTargetId[];
  defaultOptions: Partial<JobLaunchOptions>;
}

export interface RustTargetMeta {
  id: RustTargetId;
  label: string;
  description: string;
  defaultFramework: RustFrameworkId;
  frameworks: Array<{ id: RustFrameworkId; label: string; description: string }>;
  supportsLivePreview: boolean;
}

export interface ParsedGrillItem {
  section: 'question' | 'gap';
  n: number;
  recommendation: string | null;
  needsHuman: boolean | null;
  reason: string;
  paths: string[];
  text: string;
  absolute?: boolean;
}

export interface ParsedGrill {
  items: ParsedGrillItem[];
  stray: number;
  unclaimed: number;
  sections: Record<string, number>;
  unread: string[];
  unclosedFence: boolean;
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

export interface JobDetailResponse {
  workspace: {
    id: string;
    name: string;
    recipeId: RecipeId;
    sourceType: 'zip' | 'git' | 'greenfield';
    repoUrl?: string;
    branch?: string;
    options: JobLaunchOptions;
    inventory: SapUi5Inventory | null;
    createdAt: string;
  };
  job: FactoryJob;
  running: boolean;
  previewReady: boolean;
  artifacts: string[];
  grill: ParsedGrill | null;
  grillRaw: string | null;
  activeModel: string;
  liveRun: LiveRunMeta | null;
  usageBreakdown: UsageBreakdownItem[];
  totalEstimatedCostUsd: number;
  durations: Record<string, number>;
  totals: { tokens: number; cost: number | null };
  usageByStage: Record<string, { tokens: number; cost: number | null }>;
  recentEvents: JobEvent[];
}
