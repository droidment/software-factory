import { execFileSync, spawn } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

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
  mistakes: Array<Record<string, unknown>>;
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

export interface JobCliOptions {
  repoDir: string;
  githubToken?: string;
}

function buildEnv(opts: JobCliOptions): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    FACTORY_ROOT: opts.repoDir,
  };
  if (opts.githubToken) {
    env.GH_TOKEN = opts.githubToken;
  } else {
    env.FACTORY_NO_GH = '1';
  }
  return env;
}

export function runJobCli(opts: JobCliOptions, args: string[]): string {
  const script = join(opts.repoDir, 'factory', 'bin', 'job.mjs');
  return execFileSync(process.execPath, [script, ...args], {
    cwd: opts.repoDir,
    env: buildEnv(opts),
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 32 * 1024 * 1024,
  }).trim();
}

export function spawnJobCliStreaming(
  opts: JobCliOptions,
  args: string[],
  onChunk: (chunk: string) => void,
  signal?: AbortSignal,
): Promise<{ code: number; out: string }> {
  return new Promise((resolve, reject) => {
    const script = join(opts.repoDir, 'factory', 'bin', 'job.mjs');
    const child = spawn(process.execPath, [script, ...args], {
      cwd: opts.repoDir,
      env: buildEnv(opts),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let combined = '';
    const handle = (buf: Buffer) => {
      const s = buf.toString('utf8');
      combined += s;
      onChunk(s);
    };
    child.stdout.on('data', handle);
    child.stderr.on('data', handle);
    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          child.kill('SIGTERM');
        },
        { once: true },
      );
    }
    child.on('error', reject);
    child.on('close', (code) => {
      resolve({ code: code ?? 1, out: combined });
    });
  });
}

export function listJobs(opts: JobCliOptions): FactoryJob[] {
  const raw = runJobCli(opts, ['list', '--json']);
  return JSON.parse(raw) as FactoryJob[];
}

export function getJob(opts: JobCliOptions, jobId: string): FactoryJob {
  const raw = runJobCli(opts, ['status', jobId, '--json']);
  return JSON.parse(raw) as FactoryJob;
}

export function createLocalJob(opts: JobCliOptions, title: string, body: string): FactoryJob {
  const before = new Set(listJobs(opts).map((j) => j.id));
  const out = runJobCli(opts, ['create', '--title', title, '--body', body, '--no-setup']);
  const match = out.match(/\[([^\]]+)\]\s+stage=/);
  if (match) {
    return getJob(opts, match[1]);
  }
  const after = listJobs(opts);
  const created = after.find((j) => !before.has(j.id)) || after.at(-1);
  if (!created) throw new Error(`Failed to locate newly created job: ${out}`);
  return created;
}

export function getJobArtifactList(repoDir: string, jobId: string): string[] {
  const dir = join(repoDir, 'factory', 'jobs', jobId);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md') || f.endsWith('.log') || f.endsWith('.json'))
    .sort();
}

export function readJobArtifact(repoDir: string, jobId: string, name: string): string | null {
  const allowed = getJobArtifactList(repoDir, jobId);
  if (!allowed.includes(name)) return null;
  const full = join(repoDir, 'factory', 'jobs', jobId, name);
  return existsSync(full) ? readFileSync(full, 'utf8') : null;
}

export function readWorkspaceConfig(repoDir: string): Record<string, unknown> {
  const file = join(repoDir, 'factory', 'factory.config.json');
  if (!existsSync(file)) return {};
  return JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
}
