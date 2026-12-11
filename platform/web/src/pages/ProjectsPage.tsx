import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Coins,
  Cpu,
  GitPullRequest,
  Layers,
  MessageSquare,
  Plus,
  Sparkles,
  Users,
  Vote,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type {
  AuthorIdentity,
  BackendStack,
  FrontendStack,
  ProjectSummary,
  ProjectsMetaResponse,
} from '../lib/types';

function formatCost(usd: number | undefined): string {
  if (!usd) return '$0.00';
  return usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(2)}`;
}

const STATUS_BADGE: Record<string, string> = {
  ideation: 'border-line bg-chip text-ink-secondary',
  'spec-review': 'border-warning-border bg-warning-soft text-warning',
  'ready-to-build': 'border-success-border bg-success-soft text-success',
  building: 'border-accent-border bg-accent-soft text-accent',
  built: 'border-moss-border bg-moss-soft text-success',
};

export function ProjectsPage(props: {
  identity: AuthorIdentity;
  identityConfigured: boolean;
  onRequireIdentity: (onReady?: (id: AuthorIdentity) => void) => void;
}) {
  const navigate = useNavigate();
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [meta, setMeta] = useState<ProjectsMetaResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  // Create form state
  const [templateId, setTemplateId] = useState<'sap-s4hana-mro' | 'blank'>('sap-s4hana-mro');
  const [name, setName] = useState('SAP S/4HANA MRO Field & Planner Workbench');
  const [domain, setDomain] = useState('SAP S/4HANA Asset Management & MRO');
  const [summary, setSummary] = useState(
    'Community-designed Maintenance, Repair & Operations solution for SAP S/4HANA: breakdown notifications, work order scheduling, spare-parts reservations, and clean-core OData V4 APIs.',
  );
  const [frontend, setFrontend] = useState<FrontendStack>('sapui5');
  const [backend, setBackend] = useState<BackendStack>('abap-rap');
  const [bootstrapWithAi, setBootstrapWithAi] = useState(true);
  const [autoReply, setAutoReply] = useState(false);
  const [creating, setCreating] = useState(false);

  const loadAll = async () => {
    try {
      const [pRes, mRes] = await Promise.all([api.listProjects(), api.getProjectsMeta()]);
      setProjects(pRes.projects);
      setMeta(mRes);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
  }, []);

  const handleSelectTemplate = (id: 'sap-s4hana-mro' | 'blank') => {
    setTemplateId(id);
    const tpl = meta?.templates.find((t) => t.id === id);
    if (tpl) {
      setFrontend(tpl.defaultStack.frontend);
      setBackend(tpl.defaultStack.backend);
      setDomain(tpl.domain);
    }
    if (id === 'blank') {
      setName('');
      setSummary('');
    } else {
      setName('SAP S/4HANA MRO Field & Planner Workbench');
      setSummary(
        'Community-designed Maintenance, Repair & Operations solution for SAP S/4HANA: breakdown notifications, work order scheduling, spare-parts reservations, and clean-core OData V4 APIs.',
      );
    }
  };

  const openCreateFlow = () => {
    if (!props.identityConfigured) {
      props.onRequireIdentity(() => setShowCreate(true));
      return;
    }
    setShowCreate(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setCreating(true);
    setError(null);
    try {
      const res = await api.createProject({
        name: name.trim(),
        domain: domain.trim(),
        summary: summary.trim(),
        templateId,
        stack: { frontend, backend },
        author: props.identity,
        autoReply,
        bootstrapWithAi,
      });
      setShowCreate(false);
      navigate(`/projects/${encodeURIComponent(res.project.id)}`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const frontendLabel = (id: FrontendStack) =>
    meta?.frontends.find((f) => f.id === id)?.label || id.toUpperCase();
  const backendLabel = (id: BackendStack) =>
    meta?.backends.find((b) => b.id === id)?.label || id.toUpperCase();

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <div className="rounded-lg border border-line border-t-[3px] border-t-moss bg-surface p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-moss-border bg-moss-soft px-2.5 py-0.5 font-mono text-[11px] font-medium text-success">
            <Users className="h-3 w-3" /> Community + Gemini AI Spec Studio
          </div>
          <h1 className="text-xl font-semibold text-ink tracking-tight">
            Collaborative Solution Projects
          </h1>
          <p className="text-xs sm:text-sm text-ink-muted leading-relaxed">
            Bring domain experts, engineers, and Gemini AI together to co-author specifications,
            debate architecture decisions, choose <strong className="text-ink">React / SAPUI5 / Flutter / Rust</strong>{' '}
            frontends + <strong className="text-ink">Rust Server / ABAP RAP</strong> backends, and launch builds straight into the Software Factory.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateFlow}
          className="shrink-0 inline-flex items-center gap-2 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2.5 text-sm font-medium text-white transition cursor-pointer"
        >
          <Plus className="h-4 w-4" /> Start Collaborative Project
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-danger-border bg-danger-soft px-4 py-3 text-xs text-danger">
          {error}
        </div>
      )}

      {/* Projects Grid */}
      {loading ? (
        <div className="rounded-lg border border-line bg-surface p-10 text-center text-sm text-ink-muted">
          Loading collaborative projects...
        </div>
      ) : projects.length === 0 ? (
        <div className="rounded-lg border border-dashed border-line-strong bg-surface p-10 text-center space-y-4">
          <div className="mx-auto h-12 w-12 rounded-lg bg-accent-soft border border-accent-border flex items-center justify-center">
            <Sparkles className="h-6 w-6 text-accent" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h2 className="text-base font-semibold text-ink">No collaborative projects yet</h2>
            <p className="text-xs text-ink-muted">
              Start an SAP S/4HANA MRO solution room or a blank spec studio, invite fellow experts
              via shareable URL, and co-author the spec with Gemini AI.
            </p>
          </div>
          <button
            type="button"
            onClick={openCreateFlow}
            className="inline-flex items-center gap-2 rounded-lg bg-accent hover:bg-accent-hover px-4 py-2 text-xs font-medium text-white transition cursor-pointer"
          >
            <Plus className="h-4 w-4" /> Create First Project
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {projects.map((p) => (
            <Link
              key={p.id}
              to={`/projects/${encodeURIComponent(p.id)}`}
              className="group rounded-lg border border-line bg-surface hover:border-accent/60 p-5 transition flex flex-col justify-between gap-4"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-[11px] font-medium text-accent mb-0.5">{p.domain}</div>
                    <h3 className="text-base font-semibold text-ink group-hover:text-accent transition">
                      {p.name}
                    </h3>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wide ${
                      STATUS_BADGE[p.status] || 'border-line bg-chip text-ink-secondary'
                    }`}
                  >
                    {p.status}
                  </span>
                </div>

                <p className="text-xs text-ink-muted line-clamp-2">{p.summary || 'No summary yet.'}</p>

                <div className="flex flex-wrap gap-1.5">
                  <span className="inline-flex items-center gap-1 rounded border border-line bg-surface-subtle px-2 py-0.5 text-[11px] text-ink-secondary">
                    <Layers className="h-3 w-3 text-moss" /> {frontendLabel(p.stack.frontend)}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded border border-accent-border bg-accent-soft px-2 py-0.5 text-[11px] text-accent">
                    <Cpu className="h-3 w-3" /> {backendLabel(p.stack.backend)}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-line-subtle flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3 w-3" /> {p.memberCount}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <GitPullRequest className="h-3 w-3 text-ink-secondary" /> {p.openProposalCount} open
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Vote className="h-3 w-3 text-accent" /> {p.openDecisionCount} votes
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <MessageSquare className="h-3 w-3" /> {p.messageCount}
                  </span>
                  {p.aiUsage.calls > 0 && (
                    <span className="inline-flex items-center gap-1 text-ink font-mono">
                      <Coins className="h-3 w-3 text-accent" /> {formatCost(p.aiUsage.estimatedCostUsd)}
                    </span>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 font-semibold text-accent group-hover:translate-x-0.5 transition">
                  Open Studio <ArrowRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}

      {/* Create Project Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-3xl rounded-lg border border-line bg-surface overflow-hidden my-6">
            <div className="flex items-center justify-between px-6 py-4 border-b border-line bg-surface-subtle">
              <div>
                <h2 className="text-base font-semibold text-ink">Start a Collaborative Project</h2>
                <p className="text-xs text-ink-muted">
                  Created by {props.identity.name} ({props.identity.role})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-md p-1.5 text-ink-muted hover:bg-chip hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleCreate} className="p-6 space-y-5 max-h-[82vh] overflow-y-auto">
              {/* Starter Template */}
              <div>
                <label className="block font-mono text-xs font-semibold uppercase tracking-wider text-ink-muted mb-2">
                  Starter Blueprint
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(meta?.templates || []).map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => handleSelectTemplate(tpl.id)}
                      className={`text-left rounded-lg border p-3.5 transition cursor-pointer ${
                        templateId === tpl.id
                          ? 'border-moss bg-moss-soft'
                          : 'border-line bg-surface-subtle hover:border-line-strong'
                      }`}
                    >
                      <div className="text-xs font-semibold text-ink">{tpl.name}</div>
                      <div className="text-[11px] text-ink-muted mt-1">{tpl.tagline}</div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                    Project Name
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., SAP S/4HANA MRO Workbench"
                    className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-moss focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                    Domain / Focus Area
                  </label>
                  <input
                    type="text"
                    value={domain}
                    onChange={(e) => setDomain(e.target.value)}
                    placeholder="e.g., SAP S/4HANA Asset Management & MRO"
                    className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-moss focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Vision &amp; Goals Summary
                </label>
                <textarea
                  rows={3}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="Describe the solution, target SAP S/4HANA processes, and what you want experts + AI to explore..."
                  className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink placeholder:text-ink-faint focus:border-moss focus:outline-none"
                />
              </div>

              {/* Frontend Stack Picker */}
              <div>
                <label className="block font-mono text-xs font-semibold uppercase tracking-wider text-ink-muted mb-2">
                  Frontend Technology
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  {(meta?.frontends || []).map((fe) => (
                    <button
                      key={fe.id}
                      type="button"
                      onClick={() => setFrontend(fe.id)}
                      className={`text-left rounded-lg border p-3 transition cursor-pointer ${
                        frontend === fe.id
                          ? 'border-moss bg-moss-soft'
                          : 'border-line bg-surface-subtle hover:border-line-strong'
                      }`}
                    >
                      <div className="text-xs font-semibold text-ink">{fe.label}</div>
                      <div className="text-[11px] text-ink-muted mt-0.5">{fe.tagline}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Backend Stack Picker */}
              <div>
                <label className="block font-mono text-xs font-semibold uppercase tracking-wider text-ink-muted mb-2">
                  Backend Technology
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(meta?.backends || []).map((be) => (
                    <button
                      key={be.id}
                      type="button"
                      onClick={() => setBackend(be.id)}
                      className={`text-left rounded-lg border p-3.5 transition cursor-pointer ${
                        backend === be.id
                          ? 'border-accent bg-accent-soft'
                          : 'border-line bg-surface-subtle hover:border-line-strong'
                      }`}
                    >
                      <div className="text-xs font-semibold text-ink">{be.label}</div>
                      <div className="text-[11px] text-ink-muted mt-0.5">{be.tagline}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* AI Participation Options */}
              <div className="rounded-lg border border-line bg-surface-subtle p-3.5 space-y-2.5">
                <label className="flex items-center gap-2.5 text-xs text-ink-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bootstrapWithAi}
                    onChange={(e) => setBootstrapWithAi(e.target.checked)}
                    className="rounded border-line-strong accent-moss"
                  />
                  <span>
                    Ask <strong className="text-ink">Gemini AI</strong> to immediately kick off the room with tailored
                    ideas &amp; an initial spec proposal
                  </span>
                </label>
                <label className="flex items-center gap-2.5 text-xs text-ink-secondary cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoReply}
                    onChange={(e) => setAutoReply(e.target.checked)}
                    className="rounded border-line-strong accent-moss"
                  />
                  <span>
                    Enable <strong className="text-ink">AI Auto-Reply</strong> on every community message (can be toggled
                    anytime inside the studio)
                  </span>
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-line-subtle">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-lg border border-line bg-surface px-4 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-subtle cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || !name.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 px-5 py-2 text-xs font-medium text-white transition cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  {creating ? 'Creating Studio...' : 'Create Project Studio'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
