import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

function resolveFactoryRepoRoot(): string {
  if (process.env.FACTORY_REPO_ROOT) {
    return resolve(process.env.FACTORY_REPO_ROOT);
  }
  // Works from both platform/server/src and platform/server/dist
  let cur = here;
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(cur, 'factory', 'bin', 'job.mjs'))) {
      return cur;
    }
    cur = dirname(cur);
  }
  return resolve(here, '..', '..', '..');
}

export interface ServerConfig {
  port: number;
  dataDir: string;
  factoryRepoRoot: string;
  gcpProjectId: string;
  vertexLocation: string;
  geminiModelFast: string;
  geminiModelPro: string;
  githubToken: string;
  maxConcurrency: number;
  uploadMaxMb: number;
  webDistDir: string;
}

export function loadServerConfig(): ServerConfig {
  const factoryRepoRoot = resolveFactoryRepoRoot();
  const dataDir = resolve(process.env.DATA_DIR || join(factoryRepoRoot, 'data'));
  const webDistDir = resolve(
    process.env.WEB_DIST_DIR || join(factoryRepoRoot, 'platform', 'web', 'dist'),
  );
  return {
    port: Number(process.env.PORT || 4320),
    dataDir,
    factoryRepoRoot,
    gcpProjectId: (process.env.GCP_PROJECT_ID || process.env.GOOGLE_CLOUD_PROJECT || '').trim(),
    vertexLocation: (process.env.VERTEX_LOCATION || process.env.GOOGLE_CLOUD_LOCATION || 'global').trim(),
    geminiModelFast: (process.env.GEMINI_MODEL_FAST || 'gemini-4-hydrogen').trim(),
    geminiModelPro: (process.env.GEMINI_MODEL_PRO || 'gemini-4-neon').trim(),
    githubToken: (process.env.GITHUB_TOKEN || process.env.GH_TOKEN || '').trim(),
    maxConcurrency: Math.max(1, Number(process.env.MAX_CONCURRENCY || 2)),
    uploadMaxMb: Math.max(5, Number(process.env.UPLOAD_MAX_MB || 100)),
    webDistDir,
  };
}
