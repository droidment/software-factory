import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { FunctionDeclaration } from '@google/genai';
import type { FactoryCoreModule } from './core-bridge.js';

export interface AgentToolContext {
  agentName: string;
  round: number;
  jobDir: string;
  worktree: string;
  repoDir: string;
  core: FactoryCoreModule;
  onTerminalChunk?: (chunk: string) => void;
  signal?: AbortSignal;
}

export const AGENT_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'read_file',
    description:
      'Read a UTF-8 text file inside the job directory or worktree. Supports optional 1-based start_line and end_line.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute or worktree-relative file path.' },
        start_line: { type: 'integer', description: 'Optional 1-based start line.' },
        end_line: { type: 'integer', description: 'Optional 1-based end line.' },
      },
      required: ['path'],
    },
  },
  {
    name: 'write_file',
    description:
      'Create or overwrite a file. Enforces factory role write boundaries, blocks job.json, and scans for credentials.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute or worktree-relative file path.' },
        content: { type: 'string', description: 'Full UTF-8 file contents to write.' },
      },
      required: ['path', 'content'],
    },
  },
  {
    name: 'edit_file',
    description:
      'Replace an exact target substring with replacement text in an existing file. Enforces role boundaries and secret scanning.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', description: 'Absolute or worktree-relative file path.' },
        target: { type: 'string', description: 'Exact existing text to match.' },
        replacement: { type: 'string', description: 'Replacement text.' },
      },
      required: ['path', 'target', 'replacement'],
    },
  },
  {
    name: 'list_files',
    description: 'List files recursively under a directory inside the worktree or job directory (max 400 entries).',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        dir: { type: 'string', description: 'Directory path (defaults to worktree).' },
        prefix: { type: 'string', description: 'Optional relative path prefix filter.' },
      },
    },
  },
  {
    name: 'grep_files',
    description: 'Search for a plain text or regex pattern across files in a directory inside worktree or job directory.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Substring or regex pattern to search for.' },
        dir: { type: 'string', description: 'Directory to search (defaults to worktree).' },
      },
      required: ['query'],
    },
  },
  {
    name: 'run_shell',
    description:
      'Run a shell command inside the worktree (e.g., cargo test, cargo clippy, cargo fmt, trunk build, git diff, node factory/bin/checks.mjs). Never push or edit job.json.',
    parametersJsonSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'Shell command to execute.' },
        timeout_sec: { type: 'integer', description: 'Optional timeout in seconds (default 240, max 600).' },
      },
      required: ['command'],
    },
  },
];

function isInside(parent: string, target: string): boolean {
  const rp = resolve(parent);
  const rt = resolve(target);
  return rt === rp || rt.startsWith(rp + sep);
}

function resolveAgentPath(ctx: AgentToolContext, inputPath: string): string {
  const cleaned = inputPath.trim();
  if (!cleaned) throw new Error('Path cannot be empty');
  const resolved = isAbsolute(cleaned) ? resolve(cleaned) : resolve(ctx.worktree, cleaned);
  if (isInside(ctx.worktree, resolved) || isInside(ctx.jobDir, resolved)) {
    return resolved;
  }
  throw new Error(`Access denied: path "${inputPath}" is outside worktree and job directory.`);
}

function assertWritable(ctx: AgentToolContext, targetPath: string): void {
  const rt = resolve(targetPath);
  const jobJson = resolve(ctx.jobDir, 'job.json');
  if (rt === jobJson || rt.endsWith(`${sep}job.json`)) {
    throw new Error('Forbidden: agents may never modify job.json.');
  }

  const inJobDir = isInside(ctx.jobDir, rt);
  const inWorktree = isInside(ctx.worktree, rt);
  const relJob = inJobDir ? relative(ctx.jobDir, rt).replace(/\\/g, '/') : '';

  if (ctx.agentName.startsWith('factory-reviewer-')) {
    const reviewer = ctx.agentName.replace('factory-reviewer-', '');
    const expected = `review-${ctx.round}-${reviewer}.md`;
    if (!inJobDir || relJob !== expected) {
      throw new Error(
        `Reviewer "${reviewer}" may only write "${expected}" in the job directory.`,
      );
    }
    return;
  }

  if (ctx.agentName === 'factory-builder') {
    if (inJobDir) {
      const allowedJobFiles = new Set([`build-${ctx.round}.md`, 'pr.md']);
      if (!allowedJobFiles.has(relJob)) {
        throw new Error(
          `Builder may only write build-${ctx.round}.md or pr.md in the job directory.`,
        );
      }
      return;
    }
    if (!inWorktree) {
      throw new Error('Builder may only write inside the job worktree.');
    }
    return;
  }

  // Non-builder planning/approval/retro stages write artifacts only inside jobDir
  if (!inJobDir) {
    throw new Error(`Stage "${ctx.agentName}" may only write files inside the job directory.`);
  }
}

function assertNoSecrets(ctx: AgentToolContext, text: string): void {
  const hits = ctx.core.scanSecrets(text);
  if (hits.length > 0) {
    const rules = [...new Set(hits.map((h) => h.rule))].join(', ');
    throw new Error(
      `Blocked write: content matched secret rule(s): ${rules}. Read credentials from environment variables instead.`,
    );
  }
}

function listFilesRecursive(baseDir: string, prefix?: string): string[] {
  const out: string[] = [];
  const skip = new Set(['.git', 'node_modules', 'target', '.factory']);
  function walk(dir: string) {
    if (out.length >= 400) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const full = join(dir, entry.name);
      const rel = relative(baseDir, full).replace(/\\/g, '/');
      if (entry.isDirectory()) {
        walk(full);
      } else if (!prefix || rel.startsWith(prefix)) {
        out.push(rel);
        if (out.length >= 400) return;
      }
    }
  }
  if (existsSync(baseDir)) walk(baseDir);
  return out;
}

export async function executeAgentTool(
  ctx: AgentToolContext,
  name: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  try {
    switch (name) {
      case 'read_file': {
        const target = resolveAgentPath(ctx, String(args.path || ''));
        if (!existsSync(target)) {
          return { error: `File not found: ${args.path}` };
        }
        const raw = readFileSync(target, 'utf8');
        const lines = raw.split(/\r?\n/);
        const start = Math.max(1, Number(args.start_line || 1));
        const end = Math.min(lines.length, Number(args.end_line || start + 499));
        const slice = lines.slice(start - 1, end).join('\n');
        return {
          output: slice,
          total_lines: lines.length,
          shown_range: `${start}-${end}`,
          truncated: end < lines.length,
        };
      }

      case 'write_file': {
        const target = resolveAgentPath(ctx, String(args.path || ''));
        assertWritable(ctx, target);
        const content = String(args.content ?? '');
        assertNoSecrets(ctx, content);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, content, 'utf8');
        return { output: `Wrote ${content.length} bytes to ${args.path}` };
      }

      case 'edit_file': {
        const target = resolveAgentPath(ctx, String(args.path || ''));
        assertWritable(ctx, target);
        if (!existsSync(target)) {
          return { error: `File not found: ${args.path}` };
        }
        const current = readFileSync(target, 'utf8');
        const findText = String(args.target ?? '');
        const replacement = String(args.replacement ?? '');
        if (!findText || !current.includes(findText)) {
          return { error: 'Target text not found verbatim in file.' };
        }
        assertNoSecrets(ctx, replacement);
        const updated = current.replace(findText, () => replacement);
        writeFileSync(target, updated, 'utf8');
        return { output: `Updated ${args.path}` };
      }

      case 'list_files': {
        const dir = args.dir ? resolveAgentPath(ctx, String(args.dir)) : ctx.worktree;
        if (!existsSync(dir)) return { error: `Directory not found: ${args.dir}` };
        const files = listFilesRecursive(dir, args.prefix ? String(args.prefix) : undefined);
        return { output: files.join('\n'), count: files.length, truncated: files.length >= 400 };
      }

      case 'grep_files': {
        const dir = args.dir ? resolveAgentPath(ctx, String(args.dir)) : ctx.worktree;
        if (!existsSync(dir)) return { error: `Directory not found: ${args.dir}` };
        const query = String(args.query || '');
        if (!query) return { error: 'query is required' };
        let regex: RegExp;
        try {
          regex = new RegExp(query, 'i');
        } catch {
          regex = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
        }
        const files = listFilesRecursive(dir);
        const hits: string[] = [];
        for (const rel of files) {
          if (hits.length >= 120) break;
          const full = join(dir, rel);
          try {
            const text = readFileSync(full, 'utf8');
            const lines = text.split(/\r?\n/);
            for (let i = 0; i < lines.length; i++) {
              if (regex.test(lines[i])) {
                hits.push(`${rel}:${i + 1}: ${lines[i].slice(0, 200)}`);
                if (hits.length >= 120) break;
              }
            }
          } catch {
            // ignore binary/unreadable files
          }
        }
        return { output: hits.join('\n') || 'No matches found.', count: hits.length };
      }

      case 'run_shell': {
        const command = String(args.command || '').trim();
        if (!command) return { error: 'command cannot be empty' };
        if (/job\.json/i.test(command) && /(>|tee|sed\s+-i|rm|mv|cp|cat\s+>|echo\s+.*>)/i.test(command)) {
          return { error: 'Forbidden: shell commands may not write to job.json.' };
        }
        if (/\bgit\s+push\b|\bgh\s+pr\s+(create|merge)\b/i.test(command)) {
          return { error: 'Forbidden: agents may not push or open/merge PRs.' };
        }
        if (ctx.agentName.startsWith('factory-reviewer-') && /\bgit\s+(commit|checkout|reset|clean|rebase|merge)\b/i.test(command)) {
          return { error: 'Forbidden: reviewers are read-only and may not mutate git state.' };
        }

        const timeoutMs = Math.min(600, Math.max(10, Number(args.timeout_sec || 240))) * 1000;
        const result = await runShellCommand(command, ctx.worktree, timeoutMs, ctx.onTerminalChunk, ctx.signal);
        return {
          exit_code: result.code,
          output: result.output.slice(-24_000),
        };
      }

      default:
        return { error: `Unknown tool: ${name}` };
    }
  } catch (err) {
    return { error: (err as Error).message };
  }
}

function runShellCommand(
  command: string,
  cwd: string,
  timeoutMs: number,
  onChunk?: (chunk: string) => void,
  signal?: AbortSignal,
): Promise<{ code: number; output: string }> {
  return new Promise((resolvePromise) => {
    const child = spawn(command, {
      cwd,
      shell: true,
      env: { ...process.env, CI: '1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, timeoutMs);

    const onAbort = () => {
      child.kill('SIGTERM');
    };
    signal?.addEventListener('abort', onAbort, { once: true });

    const append = (buf: Buffer) => {
      const text = buf.toString('utf8');
      output += text;
      if (output.length > 200_000) {
        output = output.slice(-150_000);
      }
      onChunk?.(text);
    };

    child.stdout.on('data', append);
    child.stderr.on('data', append);
    child.on('error', (err) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      resolvePromise({ code: 1, output: `${output}\n${err.message}` });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      if (timedOut) output += `\n[Command timed out after ${Math.round(timeoutMs / 1000)}s]`;
      resolvePromise({ code: code ?? 1, output });
    });
  });
}
