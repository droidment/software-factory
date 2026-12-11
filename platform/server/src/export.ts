import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import archiver from 'archiver';
import type { Response } from 'express';
import type { FactoryJob } from './factory-cli.js';
import { copyCleanSource } from './ingest.js';
import type { WorkspaceMetadata } from './recipes/types.js';

export function resolveExportSourceDir(ws: WorkspaceMetadata, job: FactoryJob): string {
  const activeRoot = job.worktree && existsSync(job.worktree) ? job.worktree : ws.repoDir;
  if (ws.recipeId === 'sapui5-to-rust') {
    const rustApp = join(activeRoot, 'rust-app');
    if (existsSync(rustApp)) return rustApp;
    const mergedRust = join(ws.repoDir, 'rust-app');
    if (existsSync(mergedRust)) return mergedRust;
  }
  return activeRoot;
}

export function streamProjectZip(sourceDir: string, archiveName: string, res: Response): void {
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', `attachment; filename="${archiveName}.zip"`);

  const archive = archiver('zip', { zlib: { level: 6 } });
  archive.on('error', (err) => {
    if (!res.headersSent) {
      res.status(500).json({ error: err.message });
    } else {
      res.end();
    }
  });
  archive.pipe(res);
  archive.glob('**/*', {
    cwd: sourceDir,
    dot: true,
    ignore: ['target/**', '.git/**', 'node_modules/**', '.factory/**', 'factory/jobs/**'],
  });
  void archive.finalize();
}

export function exportToGitHub(params: {
  dataDir: string;
  ws: WorkspaceMetadata;
  job: FactoryJob;
  mode: 'new-repo' | 'pr';
  repoName?: string;
  visibility?: 'private' | 'public';
  targetRepoUrl?: string;
  branchName?: string;
  token: string;
  prTitle?: string;
  prBody?: string;
}): { url: string; mode: string } {
  if (!params.token) {
    throw new Error('A GitHub token is required to push or open a Pull Request.');
  }
  const sourceDir = resolveExportSourceDir(params.ws, params.job);
  const env = { ...process.env, GH_TOKEN: params.token };
  const tmpExport = join(params.dataDir, 'tmp', `export-${params.ws.id}-${params.job.id}-${Date.now()}`);
  mkdirSync(tmpExport, { recursive: true });

  const runGit = (args: string[], cwd: string) =>
    execFileSync('git', args, { cwd, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

  try {
    if (params.mode === 'new-repo') {
      const repoName = (params.repoName || `${params.ws.name}-rust`).replace(/[^a-zA-Z0-9._-]/g, '-');
      copyCleanSource(sourceDir, tmpExport);
      runGit(['init', '-b', 'main'], tmpExport);
      runGit(['config', 'user.name', 'Software Factory'], tmpExport);
      runGit(['config', 'user.email', 'factory@local'], tmpExport);
      runGit(['add', '-A'], tmpExport);
      runGit(['commit', '-m', `Export generated Rust application (${params.job.id})`], tmpExport);

      const visFlag = params.visibility === 'public' ? '--public' : '--private';
      const out = execFileSync(
        'gh',
        ['repo', 'create', repoName, visFlag, '--source', tmpExport, '--remote', 'origin', '--push'],
        { cwd: tmpExport, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
      ).trim();

      const urlMatch = out.match(/https:\/\/github\.com\/[^\s]+/);
      return { url: urlMatch ? urlMatch[0] : out, mode: 'new-repo' };
    }

    // PR onto existing repository
    const targetUrl = params.targetRepoUrl?.trim();
    if (!targetUrl || !/^https:\/\/github\.com\/|^git@github\.com:/i.test(targetUrl)) {
      throw new Error('Provide a valid GitHub repository URL for PR export.');
    }

    const branch = (params.branchName || `factory/${params.job.id}`).replace(/[^a-zA-Z0-9._/-]/g, '-');
    const basic = Buffer.from(`x-access-token:${params.token}`).toString('base64');

    execFileSync(
      'git',
      ['-c', `http.extraheader=AUTHORIZATION: Basic ${basic}`, 'clone', '--depth', '1', targetUrl, tmpExport],
      { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );

    runGit(['config', 'user.name', 'Software Factory'], tmpExport);
    runGit(['config', 'user.email', 'factory@local'], tmpExport);
    runGit(['checkout', '-b', branch], tmpExport);

    const destSubdir = params.ws.recipeId === 'sapui5-to-rust' ? resolve(tmpExport, 'rust-app') : tmpExport;
    copyCleanSource(sourceDir, destSubdir);

    runGit(['add', '-A'], tmpExport);
    const changes = runGit(['status', '--porcelain'], tmpExport);
    if (!changes) {
      throw new Error('No file changes to commit against target repository.');
    }
    runGit(['commit', '-m', params.prTitle || params.job.title], tmpExport);

    execFileSync(
      'git',
      ['-c', `http.extraheader=AUTHORIZATION: Basic ${basic}`, 'push', '-u', 'origin', branch],
      { cwd: tmpExport, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    );

    const prOut = execFileSync(
      'gh',
      [
        'pr',
        'create',
        '--repo',
        targetUrl,
        '--head',
        branch,
        '--title',
        params.prTitle || params.job.title,
        '--body',
        params.prBody || `Generated by Software Factory (job \`${params.job.id}\`).`,
      ],
      { cwd: tmpExport, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).trim();

    const urlMatch = prOut.match(/https:\/\/github\.com\/[^\s]+/);
    return { url: urlMatch ? urlMatch[0] : prOut, mode: 'pr' };
  } finally {
    rmSync(tmpExport, { recursive: true, force: true });
  }
}
