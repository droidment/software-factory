import { execFileSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, posix, resolve, sep } from 'node:path';
import AdmZip from 'adm-zip';
import { v4 as uuidv4 } from 'uuid';
import { loadFactoryCore } from './core-bridge.js';
import { buildWorkspaceFactoryConfig } from './recipes/registry.js';
import { analyzeSapUi5Directory } from './recipes/sapui5-to-rust/analyzer.js';
import type { JobLaunchOptions, SapUi5Inventory, WorkspaceMetadata } from './recipes/types.js';

const MAX_ZIP_FILES = 10_000;
const MAX_ZIP_BYTES = 500 * 1024 * 1024;

export function safeJoinWithin(rootDir: string, relPosix: string): string {
  const cleaned = relPosix.replace(/\\/g, '/');
  if (!cleaned || cleaned.startsWith('/') || /^[a-zA-Z]:/.test(cleaned)) {
    throw new Error(`Unsafe archive entry path: ${relPosix}`);
  }
  const normalized = posix.normalize(cleaned);
  if (normalized === '..' || normalized.startsWith('../') || normalized.includes('/../')) {
    throw new Error(`Path traversal detected in archive entry: ${relPosix}`);
  }
  const resolvedRoot = resolve(rootDir);
  const target = resolve(resolvedRoot, ...normalized.split('/'));
  if (target !== resolvedRoot && !target.startsWith(resolvedRoot + sep)) {
    throw new Error(`Archive entry escapes target directory: ${relPosix}`);
  }
  return target;
}

export function stageZipUpload(zipPath: string, stagingDir: string): string {
  mkdirSync(stagingDir, { recursive: true });
  const zip = new AdmZip(zipPath);
  const entries = zip.getEntries();
  if (entries.length > MAX_ZIP_FILES) {
    throw new Error(`Archive exceeds maximum file limit (${MAX_ZIP_FILES})`);
  }

  let totalBytes = 0;
  for (const entry of entries) {
    // Reject symlinks in Unix external file attributes (mode & 0o170000 === 0o120000)
    const unixMode = (entry.header.attr >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      throw new Error(`Symlink entries are not allowed in archive: ${entry.entryName}`);
    }
    const targetPath = safeJoinWithin(stagingDir, entry.entryName);
    if (entry.isDirectory) {
      mkdirSync(targetPath, { recursive: true });
      continue;
    }
    const data = entry.getData();
    totalBytes += data.length;
    if (totalBytes > MAX_ZIP_BYTES) {
      throw new Error(`Archive exceeds maximum uncompressed size (500 MB)`);
    }
    mkdirSync(dirname(targetPath), { recursive: true });
    writeFileSync(targetPath, data);
  }

  // If the zip had a single root directory wrapper (e.g., repo-main/), unwrap it cleanly
  const topEntries = readdirSync(stagingDir, { withFileTypes: true }).filter(
    (d) => d.name !== '__MACOSX',
  );
  if (topEntries.length === 1 && topEntries[0].isDirectory()) {
    return join(stagingDir, topEntries[0].name);
  }
  return stagingDir;
}

export function stageGitClone(
  repoUrl: string,
  branch: string | undefined,
  token: string | undefined,
  stagingDir: string,
): string {
  if (!/^https?:\/\/|^ssh:\/\/|^git@|^file:\/\//i.test(repoUrl.trim())) {
    throw new Error('Repository URL must use https://, http://, ssh://, git@, or file://');
  }
  mkdirSync(dirname(stagingDir), { recursive: true });
  if (existsSync(stagingDir)) rmSync(stagingDir, { recursive: true, force: true });

  const args: string[] = [];
  if (token) {
    const basic = Buffer.from(`x-access-token:${token}`).toString('base64');
    args.push('-c', `http.extraheader=AUTHORIZATION: Basic ${basic}`);
  }
  args.push('clone', '--depth', '1');
  if (branch?.trim()) {
    args.push('--branch', branch.trim());
  }
  args.push(repoUrl.trim(), stagingDir);

  execFileSync('git', args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    encoding: 'utf8',
    timeout: 120_000,
  });

  // Remove .git from staged dir so workspace creates a clean factory-ready git history if needed,
  // or keep existing git history if generic-software. We handle that in createWorkspace.
  return stagingDir;
}

function runGit(args: string[], cwd: string): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }).trim();
}

function ensureGitRepo(repoDir: string, commitMsg: string): void {
  const isGit = existsSync(join(repoDir, '.git'));
  if (!isGit) {
    runGit(['init', '-b', 'main'], repoDir);
  }
  runGit(['config', 'user.name', 'Software Factory'], repoDir);
  runGit(['config', 'user.email', 'factory@local'], repoDir);

  const hasHead = (() => {
    try {
      runGit(['rev-parse', '--verify', 'HEAD'], repoDir);
      return true;
    } catch {
      return false;
    }
  })();

  if (!hasHead) {
    runGit(['add', '-A'], repoDir);
    const status = runGit(['status', '--porcelain'], repoDir);
    if (!status) {
      writeFileSync(join(repoDir, '.gitkeep'), '');
      runGit(['add', '.gitkeep'], repoDir);
    }
    runGit(['commit', '-m', commitMsg], repoDir);
  }
}

export function copyCleanSource(srcDir: string, destDir: string): void {
  mkdirSync(destDir, { recursive: true });
  cpSync(srcDir, destDir, {
    recursive: true,
    filter: (source) => {
      const name = source.split(/[/\\]/).pop() || '';
      if (name === '.git' || name === '__MACOSX' || name === '.factory') return false;
      try {
        if (lstatSync(source).isSymbolicLink()) return false;
      } catch {
        return false;
      }
      return true;
    },
  });
}

export async function createWorkspace(params: {
  dataDir: string;
  factoryRepoRoot: string;
  name: string;
  sourceType: 'zip' | 'git' | 'greenfield';
  stagedDir: string;
  repoUrl?: string;
  branch?: string;
  options: JobLaunchOptions;
  inventory?: SapUi5Inventory | null;
}): Promise<WorkspaceMetadata> {
  const id = `ws-${uuidv4().slice(0, 8)}`;
  const wsDir = join(params.dataDir, 'workspaces', id);
  const repoDir = join(wsDir, 'repo');
  mkdirSync(wsDir, { recursive: true });

  let inventory = params.inventory ?? null;

  if (params.options.recipeId === 'sapui5-to-rust') {
    mkdirSync(repoDir, { recursive: true });
    const sapSrcDir = join(repoDir, 'sapui5-src');
    copyCleanSource(params.stagedDir, sapSrcDir);
    if (!inventory) {
      inventory = analyzeSapUi5Directory(sapSrcDir);
    }
    writeFileSync(
      join(repoDir, 'sapui5-inventory.json'),
      `${JSON.stringify(inventory, null, 2)}\n`,
      'utf8',
    );
    writeFileSync(
      join(repoDir, 'README.md'),
      `# ${params.name}\n\nSAPUI5-to-Rust conversion workspace.\n- Original SAPUI5 source: \`sapui5-src/\`\n- Target Rust application: \`rust-app/\`\n`,
      'utf8',
    );
  } else {
    copyCleanSource(params.stagedDir, repoDir);
  }

  ensureGitRepo(repoDir, 'Initial source import');

  // Install the software factory into this workspace using the repository's own installer
  execFileSync(
    process.execPath,
    [
      join(params.factoryRepoRoot, 'install.mjs'),
      repoDir,
      '--no-labels',
      '--no-hook',
      '--no-skills',
    ],
    {
      cwd: params.factoryRepoRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );

  // Apply recipe-specific factory.config.json
  const core = await loadFactoryCore(params.factoryRepoRoot);
  const cfgPath = join(repoDir, 'factory', 'factory.config.json');
  const existingCfg = existsSync(cfgPath)
    ? (JSON.parse(readFileSync(cfgPath, 'utf8')) as Record<string, unknown>)
    : core.DEFAULT_CONFIG;
  const customCfg = buildWorkspaceFactoryConfig(existingCfg, repoDir, params.options);
  writeFileSync(cfgPath, `${JSON.stringify(customCfg, null, 2)}\n`, 'utf8');

  runGit(['add', '-A'], repoDir);
  const pending = runGit(['status', '--porcelain'], repoDir);
  if (pending) {
    runGit(['commit', '-m', 'Install software factory and recipe config'], repoDir);
  }

  const metadata: WorkspaceMetadata = {
    id,
    name: params.name,
    recipeId: params.options.recipeId,
    sourceType: params.sourceType,
    repoUrl: params.repoUrl,
    branch: params.branch,
    repoDir,
    options: params.options,
    inventory,
    createdAt: new Date().toISOString(),
  };

  writeFileSync(join(wsDir, 'workspace.json'), `${JSON.stringify(metadata, null, 2)}\n`, 'utf8');
  return metadata;
}

export function listWorkspaces(dataDir: string): WorkspaceMetadata[] {
  const root = join(dataDir, 'workspaces');
  if (!existsSync(root)) return [];
  const items: WorkspaceMetadata[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = join(root, entry.name, 'workspace.json');
    if (existsSync(file)) {
      try {
        items.push(JSON.parse(readFileSync(file, 'utf8')) as WorkspaceMetadata);
      } catch {
        // skip corrupt metadata
      }
    }
  }
  return items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getWorkspace(dataDir: string, workspaceId: string): WorkspaceMetadata | null {
  const file = join(dataDir, 'workspaces', workspaceId, 'workspace.json');
  if (!existsSync(file)) return null;
  return JSON.parse(readFileSync(file, 'utf8')) as WorkspaceMetadata;
}
