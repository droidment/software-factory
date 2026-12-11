import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  FolderGit2,
  Kanban,
  Plus,
  Search,
  Sparkles,
  Table2,
} from 'lucide-react';
import { api, formatDurationMs } from '../lib/api';
import type { HealthResponse, JobListItem } from '../lib/types';

const BOARD_GROUPS = [
  {
    id: 'plan',
    title: 'Intake & Spec',
    stages: ['intake', 'decompose', 'design', 'spec', 'grill'],
    accent: 'border-t-moss',
  },
  {
    id: 'build',
    title: 'Build & Gate',
    stages: ['build', 'gate'],
    accent: 'border-t-moss',
  },
  {
    id: 'review',
    title: 'Review & Approve',
    stages: ['review', 'approve'],
    accent: 'border-t-moss',
  },
  {
    id: 'human',
    title: 'Needs Human',
    stages: ['needs-human'],
    accent: 'border-t-accent',
  },
  {
    id: 'done',
    title: 'Shipped & Ended',
    stages: ['merged', 'rejected', 'split'],
    accent: 'border-t-moss',
  },
];

export function FactoryFloorPage({ health }: { health: HealthResponse | null }) {
  const [jobs, setJobs] = useState<JobListItem[]>([]);
  const [stats, setStats] = useState<{
    total: number;
    merged: number;
    gateFailures: number;
    tokens: number;
    cost: number | null;
  } | null>(null);
  const [concurrency, setConcurrency] = useState({ active: 0, max: 2 });
  const [viewMode, setViewMode] = useState<'board' | 'table'>('board');
  const [query, setQuery] = useState('');
  const [recipeFilter, setRecipeFilter] = useState<'all' | 'sapui5-to-rust' | 'generic-software'>('all');
  const [loading, setLoading] = useState(true);

  const load = async () => {
    try {
      const data = await api.listJobs();
      setJobs(data.jobs);
      setStats(data.stats);
      setConcurrency(data.concurrency);
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), 4000);
    const es = new EventSource('/api/events');
    es.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data);
        if (parsed.type === 'job:state' || parsed.type === 'preview:ready') {
          void load();
        }
      } catch {
        // ignore
      }
    };
    return () => {
      clearInterval(timer);
      es.close();
    };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return jobs.filter((item) => {
      if (recipeFilter !== 'all' && item.recipeId !== recipeFilter) return false;
      if (!q) return true;
      return (
        item.job.title.toLowerCase().includes(q) ||
        item.workspaceName.toLowerCase().includes(q) ||
        item.job.id.toLowerCase().includes(q)
      );
    });
  }, [jobs, query, recipeFilter]);

  const humanJobs = useMemo(
    () => jobs.filter((j) => j.job.stage === 'needs-human'),
    [jobs],
  );

  const rustReady = Boolean(health?.tools.rustc?.installed && health?.tools.trunk?.installed);

  return (
    <div className="space-y-6">
      {/* Hero / Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Factory Floor</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Deterministic agentic pipeline powered by Vertex AI Gemini &amp; isolated Rust build worktrees.
          </p>
        </div>
        <Link
          to="/new"
          className="inline-flex items-center gap-2 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2.5 text-sm font-medium text-white transition"
        >
          <Plus className="h-4 w-4" />
          New Conversion / Job
        </Link>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-5">
        <div className="rounded-lg border border-line bg-surface p-4 flex flex-col justify-between min-h-[108px]">
          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
            <span>Active Runners</span>
            <Activity className="h-4 w-4 text-ink-muted" />
          </div>
          <div className="mt-3 text-2xl font-semibold text-ink font-mono">
            {concurrency.active} <span className="text-sm font-normal text-ink-faint">/ {concurrency.max}</span>
          </div>
        </div>

        <div className="rounded-lg border border-line bg-surface p-4 flex flex-col justify-between min-h-[108px]">
          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
            <span>Shipped</span>
            <CheckCircle2 className="h-4 w-4 text-ink-muted" />
          </div>
          <div className="mt-3 text-2xl font-semibold text-ink font-mono">
            {stats?.merged ?? 0} <span className="text-sm font-normal text-ink-faint">/ {stats?.total ?? 0}</span>
          </div>
        </div>

        <div className="rounded-lg border border-line bg-surface p-4 flex flex-col justify-between min-h-[108px]">
          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
            <span>Needs Human</span>
            <AlertTriangle className="h-4 w-4 text-accent" />
          </div>
          <div className="mt-3 text-2xl font-semibold text-accent font-mono">
            {humanJobs.length}
          </div>
        </div>

        <div className="rounded-lg border border-line bg-surface p-4 flex flex-col justify-between min-h-[108px]">
          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
            <span>Vertex Tokens &amp; Spend</span>
            <Sparkles className="h-4 w-4 text-accent" />
          </div>
          <div className="mt-3 flex items-baseline gap-2 text-2xl font-semibold text-ink font-mono">
            <span>{stats?.tokens ? `${(stats.tokens / 1_000_000).toFixed(2)}M` : '0'}</span>
            {stats?.cost !== null && stats?.cost !== undefined && (
              <span className="text-sm font-normal text-accent">~${stats.cost.toFixed(2)}</span>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-line bg-surface p-4 flex flex-col justify-between min-h-[108px] sm:col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
            <span>Rust + WASM Toolchain</span>
            <Cpu className="h-4 w-4 text-accent" />
          </div>
          <div className="mt-3 flex items-center gap-2 text-sm font-semibold text-ink">
            <span
              className={`h-2.5 w-2.5 rounded-full ${
                rustReady ? 'bg-success' : 'bg-accent'
              }`}
            />
            <span>
              {rustReady ? 'Ready (Container)' : 'Local API Mode'}
            </span>
          </div>
        </div>
      </div>

      {/* Action Required Banner */}
      {humanJobs.length > 0 && (
        <div className="rounded-lg border border-accent-border bg-accent-soft p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-5 w-5 text-accent shrink-0" />
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  {humanJobs.length} job{humanJobs.length > 1 ? 's' : ''} waiting for your decision
                </h2>
                <p className="text-xs text-ink-muted">
                  Review spec questions, architectural plans, or final merge approval to keep the line moving.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              {humanJobs.slice(0, 3).map((item) => (
                <Link
                  key={item.job.id}
                  to={`/jobs/${item.workspaceId}/${item.job.id}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-accent-border bg-surface hover:border-accent px-3 py-1.5 text-xs font-medium text-ink transition"
                >
                  <span>{item.workspaceName}</span>
                  <span className="text-accent font-mono">({item.job.waitingFor || 'review'})</span>
                  <ArrowRight className="h-3.5 w-3.5 text-accent" />
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Filter & View Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-ink-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter jobs or workspaces..."
              className="w-64 sm:w-72 rounded-lg border border-line bg-surface pl-9 pr-3 py-2 text-xs text-ink placeholder:text-ink-faint focus:border-moss focus:outline-none"
            />
          </div>
          <select
            value={recipeFilter}
            onChange={(e) => setRecipeFilter(e.target.value as typeof recipeFilter)}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-medium text-ink focus:border-moss focus:outline-none"
          >
            <option value="all">All Recipes</option>
            <option value="sapui5-to-rust">SAPUI5 → Rust</option>
            <option value="generic-software">Generic Software</option>
          </select>
        </div>

        <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
          <button
            type="button"
            onClick={() => setViewMode('board')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition ${
              viewMode === 'board'
                ? 'bg-moss text-white'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Kanban className="h-3.5 w-3.5" /> Board
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition ${
              viewMode === 'table'
                ? 'bg-moss text-white'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <Table2 className="h-3.5 w-3.5" /> Table
          </button>
        </div>
      </div>

      {/* Empty State */}
      {!loading && jobs.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line-strong bg-surface p-12 text-center">
          <FolderGit2 className="mx-auto h-10 w-10 text-ink-muted" />
          <h3 className="mt-4 text-base font-semibold text-ink">No factory jobs yet</h3>
          <p className="mx-auto mt-1 max-w-md text-sm text-ink-muted">
            Upload a SAPUI5 project <code className="font-mono text-xs">.zip</code> or connect a Git repository to run automated static analysis and convert it into a tested Rust application.
          </p>
          <Link
            to="/new"
            className="mt-5 inline-flex items-center gap-2 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2 text-xs font-medium text-white transition"
          >
            <Plus className="h-4 w-4" /> Launch Your First Job
          </Link>
        </div>
      ) : viewMode === 'board' ? (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5 items-start">
          {BOARD_GROUPS.map((col) => {
            const colJobs = filtered.filter((item) => col.stages.includes(item.job.stage));
            return (
              <div
                key={col.id}
                className={`rounded-lg border border-line border-t-[3px] ${col.accent} bg-surface`}
              >
                <div className="flex items-center justify-between border-b border-line-subtle px-3.5 py-3">
                  <span className="font-mono text-xs font-semibold uppercase tracking-wider text-ink">
                    {col.title}
                  </span>
                  <span className="rounded-full bg-chip px-2 py-0.5 font-mono text-[11px] font-medium text-ink-muted">
                    {colJobs.length}
                  </span>
                </div>
                <div className="p-3 space-y-2.5 min-h-[160px]">
                  {colJobs.length === 0 ? (
                    <div className="py-12 text-center text-xs text-ink-faint">Empty</div>
                  ) : (
                    colJobs.map((item) => {
                      const totalMs = Object.values(item.durations).reduce((a, b) => a + b, 0);
                      return (
                        <Link
                          key={`${item.workspaceId}:${item.job.id}`}
                          to={`/jobs/${item.workspaceId}/${item.job.id}`}
                          className="block rounded-md border border-line bg-surface-subtle hover:border-accent/60 p-3.5 transition group"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-[13px] font-semibold leading-snug text-ink group-hover:text-accent line-clamp-2 transition">
                              {item.job.title}
                            </span>
                            {item.running && (
                              <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-accent animate-ping" />
                            )}
                          </div>
                          <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11px] text-ink-muted">
                            <span className="rounded border border-line bg-chip px-1.5 py-0.5 font-mono text-ink-secondary">
                              {item.job.stage}
                            </span>
                            {item.recipeId === 'sapui5-to-rust' && (
                              <span className="rounded border border-accent-border bg-accent-soft px-1.5 py-0.5 font-mono text-accent">
                                {item.options.rustFramework}
                              </span>
                            )}
                            <span className="font-mono">r{item.job.round}</span>
                            {totalMs > 0 && <span className="font-mono">{formatDurationMs(totalMs)}</span>}
                          </div>
                          {(item.activeModel || item.totalEstimatedCostUsd > 0) && (
                            <div className="mt-2 flex items-center justify-between gap-2 text-[11px]">
                              {item.activeModel ? (
                                <span className="rounded border border-line bg-chip px-1.5 py-0.5 font-mono text-ink-muted">
                                  {item.activeModel}
                                </span>
                              ) : (
                                <span />
                              )}
                              {item.totalEstimatedCostUsd > 0 && (
                                <span className="font-mono text-xs font-medium text-ink ml-auto">
                                  ~${item.totalEstimatedCostUsd.toFixed(2)}
                                </span>
                              )}
                            </div>
                          )}
                          {item.job.stage === 'needs-human' && item.job.blockedReason && (
                            <p className="mt-2.5 rounded border border-accent-border bg-accent-soft px-2 py-1 text-[11px] text-accent line-clamp-2">
                              {item.job.blockedReason}
                            </p>
                          )}
                          {(item.previewReady || item.job.stage === 'merged') && (
                            <div className="mt-3 flex items-center gap-2 pt-2.5 border-t border-line-subtle text-xs">
                              {item.previewReady && (
                                <span className="inline-flex items-center gap-1.5 font-medium text-ink-secondary">
                                  <ExternalLink className="h-3.5 w-3.5" /> WASM Preview
                                </span>
                              )}
                              <span className="inline-flex items-center gap-1.5 font-medium text-accent ml-auto">
                                <Download className="h-3.5 w-3.5" /> Ready
                              </span>
                            </div>
                          )}
                        </Link>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line bg-surface">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-line bg-surface-subtle text-ink-muted">
              <tr>
                <th className="px-4 py-3 font-mono font-semibold uppercase tracking-wider text-[11px]">Job</th>
                <th className="px-4 py-3 font-mono font-semibold uppercase tracking-wider text-[11px]">Recipe / Target</th>
                <th className="px-4 py-3 font-mono font-semibold uppercase tracking-wider text-[11px]">Stage</th>
                <th className="px-4 py-3 font-mono font-semibold uppercase tracking-wider text-[11px]">Model</th>
                <th className="px-4 py-3 font-mono font-semibold uppercase tracking-wider text-[11px]">Round</th>
                <th className="px-4 py-3 font-mono font-semibold uppercase tracking-wider text-[11px]">Tokens / Est. Cost</th>
                <th className="px-4 py-3 font-mono font-semibold uppercase tracking-wider text-[11px] text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-subtle">
              {filtered.map((item) => (
                <tr key={`${item.workspaceId}:${item.job.id}`} className="hover:bg-surface-subtle/70 transition">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-ink">{item.job.title}</div>
                    <div className="text-[11px] text-ink-muted font-mono">
                      {item.workspaceName} · {item.job.id}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-ink-secondary">
                    {item.recipeId === 'sapui5-to-rust'
                      ? `SAPUI5 → ${item.options.rustTarget} (${item.options.rustFramework})`
                      : 'Generic Software'}
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full border border-line bg-chip px-2.5 py-0.5 font-mono text-[11px] text-ink-secondary">
                      {item.job.stage}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-ink-muted">
                    {item.activeModel || '-'}
                  </td>
                  <td className="px-4 py-3 font-mono text-ink-secondary">{item.job.round}</td>
                  <td className="px-4 py-3 font-mono text-ink-secondary">
                    {item.totals.tokens ? `${Math.round(item.totals.tokens / 1000)}k` : '-'}
                    {item.totalEstimatedCostUsd > 0 ? (
                      <span className="ml-1.5 text-accent font-medium">
                        (~${item.totalEstimatedCostUsd.toFixed(2)})
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link
                      to={`/jobs/${item.workspaceId}/${item.job.id}`}
                      className="text-accent hover:underline font-medium"
                    >
                      Open Workbench →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
