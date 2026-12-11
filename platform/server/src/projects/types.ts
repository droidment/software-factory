export type FrontendStack = 'react' | 'sapui5' | 'flutter' | 'rust';

export type BackendStack = 'rust-server' | 'abap-rap';

export type ProjectStatus = 'ideation' | 'spec-review' | 'ready-to-build' | 'building' | 'built';

export type AiPersonaId = 'co-author' | 'sap-expert' | 'architect' | 'challenger';

export type AiAssistAction =
  | 'brainstorm'
  | 'sap-expert'
  | 'critique'
  | 'draft-patch'
  | 'bootstrap-spec';

export interface AuthorIdentity {
  id: string;
  name: string;
  role: string;
  kind: 'human' | 'ai';
  persona?: AiPersonaId;
}

export interface ProjectStack {
  frontend: FrontendStack;
  backend: BackendStack;
  rustFrontendFramework?: 'leptos' | 'tauri';
  notes?: string;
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
