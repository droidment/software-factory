import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  Code2,
  Download,
  ExternalLink,
  Eye,
  FileText,
  GitPullRequest,
  Laptop,
  Monitor,
  Play,
  RefreshCw,
  Send,
  Smartphone,
  Square,
  Terminal,
  XCircle,
} from 'lucide-react';
import { ExportGitHubModal } from '../components/ExportGitHubModal';
import { GrillPanel } from '../components/GrillPanel';
import { MarkdownView } from '../components/MarkdownView';
import { PipelineStepper } from '../components/PipelineStepper';
import { api, formatDurationMs } from '../lib/api';
import type { JobDetailResponse, JobEvent, LiveRunMeta } from '../lib/types';

type TabId = 'stream' | 'overview' | 'code' | 'preview' | 'artifacts';

export function JobWorkbenchPage() {
  const { workspaceId = '', jobId = '' } = useParams();
  const [data, setData] = useState<JobDetailResponse | null>(null);
  const [liveOverride, setLiveOverride] = useState<LiveRunMeta | null>(null);
  const [events, setEvents] = useState<JobEvent[]>([]);
  const [tab, setTab] = useState<TabId>('stream');
  const [busy, setBusy] = useState(false);
  const [actionErr, setActionErr] = useState<string | null>(null);
  const [feedbackText, setFeedbackText] = useState('');
  const [showExportModal, setShowExportModal] = useState(false);

  // Overview / Artifacts state
  const [overviewDoc, setOverviewDoc] = useState<string>('');
  const [selectedArtifact, setSelectedArtifact] = useState<string>('');
  const [artifactContent, setArtifactContent] = useState<string>('');
  const [artifactRaw, setArtifactRaw] = useState(false);

  // Code & Diff state
  const [filesData, setFilesData] = useState<{
    sapFiles: string[];
    rustFiles: string[];
    diff: string;
  } | null>(null);
  const [codeArea, setCodeArea] = useState<'rust' | 'sapui5' | 'diff'>('rust');
  const [selectedFile, setSelectedFile] = useState<string>('');
  const [fileContent, setFileContent] = useState<string>('');

  // Live WASM preview state
  const [previewWidth, setPreviewWidth] = useState<'100%' | '768px' | '390px'>('100%');
  const [previewNonce, setPreviewNonce] = useState(0);

  const streamEndRef = useRef<HTMLDivElement>(null);

  const loadJob = async () => {
    try {
      const res = await api.getJob(workspaceId, jobId);
      setData(res);
      setLiveOverride(res.liveRun);
      setEvents((prev) => (prev.length >= res.recentEvents.length ? prev : res.recentEvents));

      // Load primary overview doc (pr.md > design.md > spec.md > intake.md > issue.md)
      const preferred = ['pr.md', 'decision.md', 'design.md', 'spec.md', 'intake.md', 'issue.md'].find(
        (n) => res.artifacts.includes(n),
      );
      if (preferred) {
        const text = await api.getArtifact(workspaceId, jobId, preferred);
        setOverviewDoc(text);
      }
    } catch (err) {
      setActionErr((err as Error).message);
    }
  };

  useEffect(() => {
    void loadJob();
    const es = new EventSource(
      `/api/events?workspaceId=${encodeURIComponent(workspaceId)}&jobId=${encodeURIComponent(jobId)}`,
    );
    es.onmessage = (ev) => {
      try {
        const parsed = JSON.parse(ev.data) as JobEvent;
        if (parsed.type === 'usage:live' && parsed.model) {
          setLiveOverride({
            stage: parsed.stage || '',
            agent: parsed.agent || '',
            model: parsed.model,
            location: parsed.location,
            tokens: parsed.tokens ?? 0,
            promptTokens: parsed.promptTokens ?? 0,
            outputTokens: parsed.outputTokens ?? 0,
            cachedTokens: parsed.cachedTokens ?? 0,
            estimatedCostUsd: parsed.estimatedCostUsd ?? 0,
          });
          return;
        }
        if (parsed.type === 'agent:start' && parsed.model) {
          setLiveOverride({
            stage: parsed.stage || '',
            agent: parsed.agent || '',
            model: parsed.model,
            location: parsed.location,
            tokens: 0,
            promptTokens: 0,
            outputTokens: 0,
            cachedTokens: 0,
            estimatedCostUsd: 0,
          });
        }
        setEvents((prev) => [...prev.slice(-400), parsed]);
        if (parsed.type === 'job:state' || parsed.type === 'preview:ready' || parsed.type === 'gate:done') {
          void loadJob();
        }
      } catch {
        // ignore
      }
    };
    const poll = setInterval(() => void loadJob(), 6000);
    return () => {
      es.close();
      clearInterval(poll);
    };
  }, [workspaceId, jobId]);

  useEffect(() => {
    if (tab === 'stream') {
      streamEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [events.length, tab]);

  useEffect(() => {
    if (tab === 'code') {
      api
        .getFiles(workspaceId, jobId)
        .then((res) => {
          setFilesData(res);
          if (!selectedFile && res.rustFiles.length > 0) {
            setSelectedFile(res.rustFiles[0]);
            void api
              .getFileContent(workspaceId, jobId, 'rust', res.rustFiles[0])
              .then(setFileContent)
              .catch(() => {});
          }
        })
        .catch(() => {});
    }
  }, [tab, workspaceId, jobId]);

  useEffect(() => {
    if (tab === 'artifacts' && data?.artifacts.length && !selectedArtifact) {
      const first = data.artifacts[data.artifacts.length - 1];
      setSelectedArtifact(first);
      void api.getArtifact(workspaceId, jobId, first).then(setArtifactContent).catch(() => {});
    }
  }, [tab, data?.artifacts]);

  const terminalText = useMemo(() => {
    return events
      .filter((e) => e.type === 'terminal:chunk' && e.output)
      .map((e) => e.output)
      .join('');
  }, [events]);

  const runAction = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setActionErr(null);
    try {
      await fn();
      await loadJob();
    } catch (err) {
      setActionErr((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!data) {
    return (
      <div className="p-8 text-center text-sm text-ink-muted">
        {actionErr ? (
          <div className="text-danger">{actionErr}</div>
        ) : (
          'Loading factory job workbench...'
        )}
      </div>
    );
  }

  const { workspace, job, running, previewReady } = data;
  const durations = data.durations || {};
  const totalMs = Object.values(durations).reduce((a, b) => a + b, 0);
  const completedTokens = (job.usage || []).reduce((s, u) => s + u.tokens, 0);
  const completedCost = (data.usageBreakdown || [])
    .filter((u) => !u.inFlight)
    .reduce((s, u) => s + u.costUsd, 0);
  const activeLive = liveOverride || data.liveRun;
  const activeModel = activeLive?.model || data.activeModel;
  const totalTokens = activeLive ? completedTokens + activeLive.tokens : (data.totals?.tokens ?? 0);
  const totalCost = activeLive
    ? completedCost + activeLive.estimatedCostUsd
    : (data.totalEstimatedCostUsd ?? data.totals?.cost ?? null);
  const previewUrl = `/preview/${encodeURIComponent(workspaceId)}/${encodeURIComponent(jobId)}/`;
  const downloadUrl = `/api/jobs/${encodeURIComponent(workspaceId)}/${encodeURIComponent(jobId)}/download`;
  const currentVerdicts = (job.verdicts || {})[String(job.round)] || {};

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="rounded-lg border border-line border-t-[3px] border-t-moss bg-surface p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs text-ink-muted">
              <Link to="/" className="inline-flex items-center gap-1 hover:text-accent transition">
                <ArrowLeft className="h-3.5 w-3.5" /> Factory Floor
              </Link>
              <span>/</span>
              <span className="font-mono text-ink-secondary">{workspace.name}</span>
              <span>/</span>
              <span className="font-mono text-accent">{job.id}</span>
            </div>
            <h1 className="text-xl font-semibold text-ink">{job.title}</h1>
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono font-medium border ${
                  job.stage === 'merged'
                    ? 'bg-success-soft text-success border-success-border'
                    : job.stage === 'needs-human'
                      ? 'bg-accent-soft text-accent border-accent-border'
                      : job.stage === 'rejected'
                        ? 'bg-danger-soft text-danger border-danger-border'
                        : 'bg-moss-soft text-ink border-moss-border'
                }`}
              >
                {job.stage}
              </span>
              {workspace.recipeId === 'sapui5-to-rust' && (
                <span className="rounded-full bg-accent-soft border border-accent-border px-2.5 py-0.5 font-mono text-accent">
                  {workspace.options.rustTarget} · {workspace.options.rustFramework}
                </span>
              )}
              <span className="rounded-full bg-chip border border-line px-2.5 py-0.5 font-mono text-ink-secondary inline-flex items-center gap-1.5">
                {running && <span className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse" />}
                {running ? 'Active: ' : 'Model: '}
                {activeModel}
              </span>
              <span className="text-ink-muted font-mono">Round {job.round}</span>
              <span className="text-ink-muted font-mono">{formatDurationMs(totalMs)}</span>
              <span className="text-ink-muted font-mono">
                {totalTokens.toLocaleString()} tokens
                {totalCost !== null && totalTokens > 0 ? (
                  <span className="ml-1.5 text-accent font-semibold">
                    (~${totalCost.toFixed(2)})
                  </span>
                ) : null}
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {running ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => runAction(() => api.stopJob(workspaceId, jobId))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-danger-border bg-danger-soft hover:opacity-90 px-3 py-1.5 text-xs font-semibold text-danger cursor-pointer transition"
              >
                <Square className="h-3.5 w-3.5" /> Pause
              </button>
            ) : (
              !['merged', 'rejected', 'split', 'needs-human'].includes(job.stage) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runAction(() => api.startJob(workspaceId, jobId))}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-3 py-1.5 text-xs font-medium text-white cursor-pointer transition"
                >
                  <Play className="h-3.5 w-3.5" /> Run / Resume
                </button>
              )
            )}

            <a
              href={downloadUrl}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-subtle hover:border-line-strong px-3 py-1.5 text-xs font-medium text-ink transition"
            >
              <Download className="h-3.5 w-3.5 text-accent" /> Download .zip
            </a>

            <button
              type="button"
              onClick={() => setShowExportModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-subtle hover:border-line-strong px-3 py-1.5 text-xs font-medium text-ink cursor-pointer transition"
            >
              <GitPullRequest className="h-3.5 w-3.5 text-ink-secondary" /> Push to GitHub
            </button>

            {previewReady && (
              <button
                type="button"
                onClick={() => setTab('preview')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-moss hover:bg-moss-hover px-3 py-1.5 text-xs font-medium text-white cursor-pointer transition"
              >
                <Eye className="h-3.5 w-3.5" /> Live WASM Preview
              </button>
            )}
          </div>
        </div>

        <PipelineStepper
          currentStage={job.stage}
          history={job.history}
          durations={durations}
          running={running}
        />
      </div>

      {actionErr && (
        <div className="rounded-lg border border-danger-border bg-danger-soft px-4 py-2.5 text-xs text-danger">
          {actionErr}
        </div>
      )}

      {/* Needs Human Command Panel */}
      {job.stage === 'needs-human' && (
        <div className="rounded-lg border border-accent-border bg-accent-soft p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="h-5 w-5 text-accent" />
              <div>
                <h2 className="text-sm font-semibold text-ink">
                  Human Decision Required ({job.waitingFor || 'guidance'})
                </h2>
                <p className="text-xs text-ink-secondary">{job.blockedReason}</p>
              </div>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                runAction(() => api.rejectJob(workspaceId, jobId, 'Rejected by human in Web UI'))
              }
              className="inline-flex items-center gap-1 rounded-lg border border-danger-border bg-surface hover:bg-danger-soft px-2.5 py-1.5 text-xs font-medium text-danger cursor-pointer transition"
            >
              <XCircle className="h-3.5 w-3.5" /> Reject Job
            </button>
          </div>

          {job.waitingFor === 'answers' && (data.grill || data.grillRaw) ? (
            <GrillPanel
              grill={data.grill}
              grillRaw={data.grillRaw}
              busy={busy}
              onAcceptAll={() => runAction(() => api.approveHuman(workspaceId, jobId))}
              onSubmitAnswers={(text) => runAction(() => api.sendFeedback(workspaceId, jobId, text))}
            />
          ) : (
            <div className="space-y-3">
              {(job.waitingFor === 'plan' || job.waitingFor === 'approval' || job.waitingFor === 'host') && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction(() => api.approveHuman(workspaceId, jobId))}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-moss hover:bg-moss-hover disabled:opacity-50 px-4 py-2 text-xs font-medium text-white cursor-pointer transition"
                  >
                    <Check className="h-4 w-4" />
                    {job.waitingFor === 'plan' ? 'Approve Plan & Start Build' : 'Approve & Merge'}
                  </button>
                </div>
              )}

              {!job.waitingFor && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => runAction(() => api.sendFeedback(workspaceId, jobId, 'Retry stage'))}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-moss hover:bg-moss-hover disabled:opacity-50 px-4 py-2 text-xs font-medium text-white cursor-pointer transition"
                  >
                    <RefreshCw className="h-4 w-4" />
                    Retry Stage
                  </button>
                </div>
              )}

              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={feedbackText}
                  onChange={(e) => setFeedbackText(e.target.value)}
                  placeholder="Send feedback or instructions to resume the job..."
                  className="flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink placeholder:text-ink-faint focus:border-moss focus:outline-none"
                />
                <button
                  type="button"
                  disabled={busy || !feedbackText.trim()}
                  onClick={() =>
                    runAction(async () => {
                      await api.sendFeedback(workspaceId, jobId, feedbackText.trim());
                      setFeedbackText('');
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 px-4 py-2 text-xs font-medium text-white cursor-pointer transition"
                >
                  <Send className="h-3.5 w-3.5" /> Send Feedback &amp; Resume
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-line overflow-x-auto">
        {(
          [
            { id: 'stream', label: 'Live Stream & Compiler', icon: Terminal },
            { id: 'overview', label: 'Overview & Diagrams', icon: GitPullRequest },
            { id: 'code', label: 'Code & Diff Explorer', icon: Code2 },
            { id: 'preview', label: `Live WASM Preview${previewReady ? ' ●' : ''}`, icon: Eye },
            { id: 'artifacts', label: `Job Artifacts (${data.artifacts.length})`, icon: FileText },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-xs font-medium whitespace-nowrap transition cursor-pointer ${
                active
                  ? 'border-accent text-accent'
                  : 'border-transparent text-ink-muted hover:text-ink'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {tab === 'stream' && (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Structured Agent Timeline */}
          <div className="rounded-lg border border-line bg-surface flex flex-col h-[560px]">
            <div className="border-b border-line-subtle bg-surface-subtle px-4 py-2.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-ink">Gemini Agent Activity</span>
              <span className="font-mono text-ink-muted">{events.length} events</span>
            </div>
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {events.filter((e) => e.type !== 'terminal:chunk').length === 0 ? (
                <div className="py-12 text-center text-xs text-ink-faint">
                  Waiting for Vertex AI runner events...
                </div>
              ) : (
                events
                  .filter((e) => e.type !== 'terminal:chunk')
                  .map((e, i) => (
                    <div
                      key={`${e.seq}-${i}`}
                      className="rounded-md border border-line bg-surface-subtle p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                        <span className="font-mono font-medium text-accent">
                          [{e.stage || e.type}] {e.agent || ''}
                        </span>
                        <span className="font-mono text-ink-faint">
                          {new Date(e.ts).toLocaleTimeString()}
                        </span>
                      </div>
                      {e.type === 'tool:call' ? (
                        <div className="mt-1 font-mono text-[11px] text-warning">
                          → {e.toolName}({JSON.stringify(e.toolArgs || {}).slice(0, 180)})
                        </div>
                      ) : e.type === 'tool:result' ? (
                        <div className="mt-1 font-mono text-[11px] text-ink-muted line-clamp-2">
                          ← {e.output}
                        </div>
                      ) : (
                        <div className="mt-1 text-ink-secondary whitespace-pre-wrap break-words">
                          {e.message}
                        </div>
                      )}
                    </div>
                  ))
              )}
              <div ref={streamEndRef} />
            </div>
          </div>

          {/* Live Compiler / Gate Terminal */}
          <div className="rounded-lg border border-line bg-code-bg flex flex-col h-[560px]">
            <div className="border-b border-header-border px-4 py-2.5 flex items-center justify-between text-xs">
              <span className="font-semibold text-code-ink flex items-center gap-2">
                <Terminal className="h-3.5 w-3.5 text-code-accent" />
                Cargo / Trunk / Gate Output
              </span>
              <span className="font-mono text-[11px] text-code-accent/70">live stdout/stderr</span>
            </div>
            <pre className="flex-1 overflow-auto p-3.5 font-mono text-[11.5px] leading-relaxed text-code-ink whitespace-pre-wrap">
              {terminalText || 'No shell or Cargo compiler output yet.'}
            </pre>
          </div>
        </div>
      )}

      {tab === 'overview' && (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="lg:col-span-2 rounded-lg border border-line bg-surface p-5">
            {overviewDoc ? (
              <MarkdownView content={overviewDoc} />
            ) : (
              <p className="text-sm text-ink-muted">No spec or PR description generated yet.</p>
            )}
          </div>
          <div className="space-y-4">
            <div className="rounded-lg border border-line bg-surface p-4 space-y-2.5">
              <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Reviewer Panel (Round {job.round})
              </h3>
              {(job.reviewers || []).length === 0 ? (
                <p className="text-xs text-ink-faint">Assigned after intake completes.</p>
              ) : (
                <div className="space-y-2">
                  {job.reviewers.map((r) => {
                    const v = currentVerdicts[r.name];
                    return (
                      <div
                        key={r.name}
                        className="flex items-center justify-between rounded-md border border-line bg-surface-subtle px-3 py-2 text-xs"
                      >
                        <div>
                          <div className="font-medium text-ink">{r.name}</div>
                          <div className="font-mono text-[10px] text-ink-muted">{r.model}</div>
                        </div>
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono text-[11px] ${
                            v?.verdict === 'pass'
                              ? 'border-success-border bg-success-soft text-success'
                              : v?.verdict === 'fail'
                                ? 'border-danger-border bg-danger-soft text-danger'
                                : 'border-line bg-chip text-ink-muted'
                          }`}
                        >
                          {v ? v.verdict.toUpperCase() : 'PENDING'}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {workspace.inventory && (
              <div className="rounded-lg border border-line bg-surface p-4 space-y-2 text-xs">
                <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  SAPUI5 Source X-Ray
                </h3>
                <div className="text-ink-secondary space-y-1">
                  <div>App ID: <code className="font-mono text-accent">{workspace.inventory.appId}</code></div>
                  <div>Views/Fragments: <b className="text-ink">{workspace.inventory.views.length}</b></div>
                  <div>Controllers: <b className="text-ink">{workspace.inventory.controllers.length}</b></div>
                  <div>OData Entities: <b className="text-ink">{workspace.inventory.entities.length}</b></div>
                  <div>Routes: <b className="text-ink">{workspace.inventory.routes.length}</b></div>
                </div>
              </div>
            )}

            <div className="rounded-lg border border-line bg-surface p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <h3 className="font-mono text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Model &amp; Cost Breakdown
                </h3>
                {totalCost !== null && (
                  <span className="font-mono font-semibold text-accent">
                    ~${totalCost.toFixed(2)}
                  </span>
                )}
              </div>
              {(data.usageBreakdown || []).length === 0 ? (
                <p className="text-ink-faint">No token usage recorded yet.</p>
              ) : (
                <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                  {data.usageBreakdown.map((u, idx) => (
                    <div
                      key={`${u.stage}-${u.at}-${idx}`}
                      className={`rounded-md border px-2.5 py-2 flex items-center justify-between gap-2 ${
                        u.inFlight
                          ? 'border-accent-border bg-accent-soft'
                          : 'border-line bg-surface-subtle'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-ink flex items-center gap-1.5">
                          <span>{u.stage}</span>
                          {u.inFlight && (
                            <span className="rounded border border-accent-border bg-surface px-1 py-0.5 text-[10px] font-mono text-accent">
                              LIVE
                            </span>
                          )}
                        </div>
                        <div className="truncate font-mono text-[10px] text-ink-muted">
                          {u.model}
                        </div>
                      </div>
                      <div className="text-right font-mono shrink-0">
                        <div className="text-accent font-medium">~${u.costUsd.toFixed(3)}</div>
                        <div className="text-[10px] text-ink-muted">
                          {(u.tokens / 1000).toFixed(1)}k tok
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'code' && (
        <div className="rounded-lg border border-line bg-surface overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b border-line bg-surface-subtle px-4 py-2.5">
            {(
              [
                { id: 'rust', label: `Generated Rust (${filesData?.rustFiles.length ?? 0})` },
                { id: 'sapui5', label: `SAPUI5 Source (${filesData?.sapFiles.length ?? 0})` },
                { id: 'diff', label: 'Full Git Diff' },
              ] as const
            ).map((mode) => (
              <button
                key={mode.id}
                type="button"
                onClick={() => {
                  setCodeArea(mode.id);
                  if (mode.id !== 'diff' && filesData) {
                    const list = mode.id === 'rust' ? filesData.rustFiles : filesData.sapFiles;
                    if (list.length > 0) {
                      setSelectedFile(list[0]);
                      void api
                        .getFileContent(workspaceId, jobId, mode.id, list[0])
                        .then(setFileContent)
                        .catch(() => {});
                    } else {
                      setSelectedFile('');
                      setFileContent('');
                    }
                  }
                }}
                className={`rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition ${
                  codeArea === mode.id
                    ? 'bg-moss text-white'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {mode.label}
              </button>
            ))}
          </div>

          {codeArea === 'diff' ? (
            <pre className="h-[540px] overflow-auto p-4 font-mono text-xs text-code-ink bg-code-bg">
              {filesData?.diff || 'No git diff against baseRef yet.'}
            </pre>
          ) : (
            <div className="grid md:grid-cols-4 h-[540px]">
              <div className="border-r border-line overflow-y-auto p-2 space-y-0.5 bg-surface-subtle">
                {(codeArea === 'rust' ? filesData?.rustFiles : filesData?.sapFiles)?.map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => {
                      setSelectedFile(f);
                      void api
                        .getFileContent(workspaceId, jobId, codeArea, f)
                        .then(setFileContent)
                        .catch(() => {});
                    }}
                    className={`w-full text-left truncate rounded px-2.5 py-1.5 font-mono text-[11px] cursor-pointer transition ${
                      selectedFile === f
                        ? 'bg-moss text-white'
                        : 'text-ink-secondary hover:bg-chip hover:text-ink'
                    }`}
                    title={f}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <pre className="md:col-span-3 overflow-auto p-4 font-mono text-xs text-code-ink bg-code-bg">
                {fileContent || 'Select a file to inspect.'}
              </pre>
            </div>
          )}
        </div>
      )}

      {tab === 'preview' && (
        <div className="rounded-lg border border-line bg-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface-subtle px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs text-ink">
              <span className="font-semibold">Live Rust WASM Preview</span>
              <span className="font-mono text-[11px] text-ink-muted">{previewUrl}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPreviewWidth('100%')}
                className={`rounded p-1.5 cursor-pointer transition ${previewWidth === '100%' ? 'bg-moss text-white' : 'text-ink-muted hover:text-ink'}`}
                title="Desktop"
              >
                <Monitor className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setPreviewWidth('768px')}
                className={`rounded p-1.5 cursor-pointer transition ${previewWidth === '768px' ? 'bg-moss text-white' : 'text-ink-muted hover:text-ink'}`}
                title="Tablet"
              >
                <Laptop className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setPreviewWidth('390px')}
                className={`rounded p-1.5 cursor-pointer transition ${previewWidth === '390px' ? 'bg-moss text-white' : 'text-ink-muted hover:text-ink'}`}
                title="Mobile"
              >
                <Smartphone className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setPreviewNonce((n) => n + 1)}
                className="rounded p-1.5 text-ink-muted hover:text-ink cursor-pointer"
                title="Reload preview"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
              <a
                href={previewUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 rounded-md border border-line bg-surface px-2.5 py-1 text-xs font-medium text-accent hover:border-accent"
              >
                Pop out <ExternalLink className="h-3 w-3" />
              </a>
            </div>
          </div>
          {previewReady ? (
            <div className="bg-surface-subtle p-4 flex justify-center">
              <iframe
                key={previewNonce}
                src={previewUrl}
                title="Rust WASM Live Preview"
                style={{ width: previewWidth }}
                className="h-[620px] rounded-md border border-line bg-white transition-all"
              />
            </div>
          ) : (
            <div className="p-12 text-center text-sm text-ink-muted">
              Live WASM preview becomes available automatically once <code className="font-mono text-xs">trunk build --release</code> completes for a WASM SPA job.
            </div>
          )}
        </div>
      )}

      {tab === 'artifacts' && (
        <div className="rounded-lg border border-line bg-surface grid md:grid-cols-4 min-h-[540px] overflow-hidden">
          <div className="border-r border-line p-2 space-y-0.5 bg-surface-subtle">
            {data.artifacts.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => {
                  setSelectedArtifact(name);
                  void api.getArtifact(workspaceId, jobId, name).then(setArtifactContent).catch(() => {});
                }}
                className={`w-full text-left truncate rounded px-2.5 py-1.5 font-mono text-xs cursor-pointer transition ${
                  selectedArtifact === name
                    ? 'bg-moss text-white'
                    : 'text-ink-secondary hover:bg-chip hover:text-ink'
                }`}
              >
                {name}
              </button>
            ))}
          </div>
          <div className="md:col-span-3 flex flex-col">
            <div className="border-b border-line-subtle bg-surface-subtle px-4 py-2 flex items-center justify-between text-xs">
              <span className="font-mono text-ink">{selectedArtifact}</span>
              <button
                type="button"
                onClick={() => setArtifactRaw((r) => !r)}
                className="rounded border border-line bg-surface px-2 py-1 text-[11px] text-ink-secondary hover:text-ink cursor-pointer"
              >
                {artifactRaw ? 'Rendered' : 'Raw Text'}
              </button>
            </div>
            <div className="p-5 overflow-auto max-h-[520px]">
              {artifactRaw || !selectedArtifact.endsWith('.md') ? (
                <pre className="font-mono text-xs text-ink-secondary whitespace-pre-wrap">{artifactContent}</pre>
              ) : (
                <MarkdownView content={artifactContent} />
              )}
            </div>
          </div>
        </div>
      )}

      {showExportModal && (
        <ExportGitHubModal
          workspaceId={workspaceId}
          jobId={jobId}
          defaultName={workspace.name}
          defaultTitle={job.title}
          onClose={() => setShowExportModal(false)}
        />
      )}
    </div>
  );
}
