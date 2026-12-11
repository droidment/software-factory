import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export interface SecretHit {
  rule: string;
  line?: number;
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

export interface FactoryCoreModule {
  STAGES: string[];
  TERMINAL: string[];
  RISKS: string[];
  SURFACES: string[];
  TYPES: string[];
  DEFAULT_CONFIG: Record<string, unknown>;
  scanSecrets(text: string): SecretHit[];
  parseGrill(text: string): ParsedGrill;
  stageDurations(job: Record<string, unknown>, now?: number): Record<string, number>;
  usageTotals(job: Record<string, unknown>, pricing?: Record<string, number>): { tokens: number; cost: number | null };
  usageByStage(job: Record<string, unknown>, pricing?: Record<string, number>): Record<string, { tokens: number; cost: number | null }>;
  computeStats(jobs: Array<Record<string, unknown>>, pricing?: Record<string, number>): Record<string, unknown>;
  roundReviewers(job: Record<string, unknown>, round?: number): Array<{ name: string; model: string }>;
  afterReviews(job: Record<string, unknown>, cfg: Record<string, unknown>): { done: boolean; pending: string[]; passed: boolean };
  reviewRange(ranges: Record<string, string> | undefined, name: string): string | null;
  mergeConfig(base: Record<string, unknown>, over: Record<string, unknown>): Record<string, unknown>;
}

let cachedCore: FactoryCoreModule | null = null;

export async function loadFactoryCore(factoryRepoRoot: string): Promise<FactoryCoreModule> {
  if (cachedCore) return cachedCore;
  const corePath = join(factoryRepoRoot, 'factory', 'lib', 'core.mjs');
  const mod = (await import(pathToFileURL(corePath).href)) as FactoryCoreModule;
  cachedCore = mod;
  return mod;
}
