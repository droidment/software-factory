import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Bot,
  Check,
  CheckCircle2,
  Coins,
  Copy,
  Download,
  Edit3,
  GitPullRequest,
  History,
  Layers,
  MessageSquare,
  Play,
  Plus,
  Rocket,
  RotateCcw,
  Send,
  Sparkles,
  ThumbsUp,
  Users,
  Vote,
  X,
  XCircle,
} from 'lucide-react';
import { MarkdownView } from '../components/MarkdownView';
import { api } from '../lib/api';
import type {
  AiAssistAction,
  AiPersonaId,
  AuthorIdentity,
  BackendStack,
  FrontendStack,
  ProjectRecord,
  ProjectStatus,
  ProjectsMetaResponse,
} from '../lib/types';

function formatCost(usd: number | undefined): string {
  if (!usd) return '$0.00';
  return usd < 0.01 ? `$${usd.toFixed(4)}` : `$${usd.toFixed(2)}`;
}

export function ProjectStudioPage(props: {
  identity: AuthorIdentity;
  identityConfigured: boolean;
  onRequireIdentity: (onReady?: (id: AuthorIdentity) => void) => void;
}) {
  const { projectId } = useParams<{ projectId: string }>();
  const navigate = useNavigate();

  const [project, setProject] = useState<ProjectRecord | null>(null);
  const [meta, setMeta] = useState<ProjectsMetaResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Studio tabs & active section
  const [leftTab, setLeftTab] = useState<'spec' | 'proposals' | 'decisions'>('spec');
  const [activeSectionId, setActiveSectionId] = useState<string>('overview');

  // Inline section editor + revision drawer
  const [editingSection, setEditingSection] = useState(false);
  const [draftContent, setDraftContent] = useState('');
  const [editSummary, setEditSummary] = useState('');
  const [savingSection, setSavingSection] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  // Human proposal form
  const [showNewProposal, setShowNewProposal] = useState(false);
  const [propSummary, setPropSummary] = useState('');
  const [propRationale, setPropRationale] = useState('');
  const [propContent, setPropContent] = useState('');

  // Raise decision form
  const [showNewDecision, setShowNewDecision] = useState(false);
  const [decQuestion, setDecQuestion] = useState('');
  const [decContext, setDecContext] = useState('');
  const [decOptionsText, setDecOptionsText] = useState('');

  // Community chat + AI state
  const [chatBody, setChatBody] = useState('');
  const [chatSectionRef, setChatSectionRef] = useState<string>('');
  const [sendingChat, setSendingChat] = useState(false);
  const [aiThinking, setAiThinking] = useState<{ active: boolean; label?: string }>({
    active: false,
  });
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  // Launch build modal
  const [showLaunchModal, setShowLaunchModal] = useState(false);
  const [buildNotes, setBuildNotes] = useState('');
  const [rustFrame, setRustFrame] = useState<'leptos' | 'tauri'>('leptos');
  const [buildTier, setBuildTier] = useState<'pro' | 'fast'>('pro');
  const [launchingBuild, setLaunchingBuild] = useState(false);

  const loadProject = async () => {
    if (!projectId) return;
    try {
      const [pRes, mRes] = await Promise.all([api.getProject(projectId), api.getProjectsMeta()]);
      setProject(pRes.project);
      setMeta(mRes);
      if (pRes.project.sections.length > 0) {
        setActiveSectionId((prev) =>
          pRes.project.sections.some((s) => s.id === prev) ? prev : pRes.project.sections[0].id,
        );
      }
      if (pRes.project.stack.rustFrontendFramework) {
        setRustFrame(pRes.project.stack.rustFrontendFramework);
      }
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadProject();
  }, [projectId]);

  // Live SSE updates
  useEffect(() => {
    if (!projectId) return;
    const es = new EventSource(`/api/events/projects/${encodeURIComponent(projectId)}`);

    const refreshOnEvent = () => {
      void api
        .getProject(projectId)
        .then((res) => setProject(res.project))
        .catch(() => {});
    };

    es.addEventListener('ai:thinking', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as {
          payload?: { active?: boolean; authorName?: string; model?: string };
        };
        setAiThinking({
          active: Boolean(data.payload?.active),
          label: data.payload?.authorName
            ? `${data.payload.authorName}${data.payload.model ? ` · ${data.payload.model}` : ''}`
            : 'Gemini AI',
        });
      } catch {
        // ignore parse errors
      }
    });

    es.addEventListener('ai:error', (ev) => {
      try {
        const data = JSON.parse((ev as MessageEvent).data) as { payload?: { error?: string } };
        if (data.payload?.error) setError(`AI turn failed: ${data.payload.error}`);
      } catch {
        // ignore
      }
      setAiThinking({ active: false });
    });

    for (const evt of [
      'project:updated',
      'message:added',
      'proposal:updated',
      'section:updated',
      'decision:updated',
      'job:launched',
    ]) {
      es.addEventListener(evt, refreshOnEvent);
    }

    return () => {
      es.close();
    };
  }, [projectId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [project?.messages.length]);

  const orderedSections = useMemo(
    () => (project ? [...project.sections].sort((a, b) => a.order - b.order) : []),
    [project],
  );

  const activeSection = useMemo(
    () => orderedSections.find((s) => s.id === activeSectionId) || orderedSections[0] || null,
    [orderedSections, activeSectionId],
  );

  const sectionRevisions = useMemo(() => {
    if (!project || !activeSection) return [];
    return [...project.revisions]
      .filter((r) => r.sectionId === activeSection.id)
      .sort((a, b) => b.version - a.version);
  }, [project, activeSection]);

  const ensureActor = (fn: (actor: AuthorIdentity) => void | Promise<void>) => {
    if (!props.identityConfigured) {
      props.onRequireIdentity((newId) => {
        void fn(newId);
      });
      return;
    }
    void fn(props.identity);
  };

  const handleCopyInvite = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedInvite(true);
      setTimeout(() => setCopiedInvite(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const handlePatchMeta = async (patch: {
    status?: ProjectStatus;
    stack?: ProjectRecord['stack'];
    aiSettings?: Partial<ProjectRecord['aiSettings']>;
  }) => {
    if (!project) return;
    try {
      const res = await api.patchProject(project.id, { ...patch, actor: props.identity });
      setProject(res.project);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleStartEdit = () => {
    if (!activeSection) return;
    ensureActor(() => {
      setDraftContent(activeSection.content);
      setEditSummary('');
      setEditingSection(true);
      setShowHistory(false);
    });
  };

  const handleSaveSection = async () => {
    if (!project || !activeSection) return;
    setSavingSection(true);
    try {
      const res = await api.updateSpecSection(project.id, activeSection.id, {
        content: draftContent,
        summary: editSummary || `Edited ${activeSection.title}`,
        author: props.identity,
      });
      setProject(res.project);
      setEditingSection(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSavingSection(false);
    }
  };

  const handleRestoreRevision = (revId: string) => {
    if (!project) return;
    ensureActor(async (actor) => {
      try {
        const res = await api.restoreRevision(project.id, revId, actor);
        setProject(res.project);
        setShowHistory(false);
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleCreateProposal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!project || !activeSection || !propSummary.trim() || !propContent.trim()) return;
    ensureActor(async (actor) => {
      try {
        const res = await api.addProposal(project.id, {
          sectionId: activeSection.id,
          summary: propSummary.trim(),
          rationale: propRationale.trim(),
          proposedContent: propContent,
          author: actor,
        });
        setProject(res.project);
        setShowNewProposal(false);
        setPropSummary('');
        setPropRationale('');
        setLeftTab('proposals');
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleVoteProposal = (proposalId: string) => {
    if (!project) return;
    ensureActor(async (actor) => {
      try {
        const res = await api.voteProposal(project.id, proposalId, actor);
        setProject(res.project);
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleResolveProposal = (proposalId: string, status: 'accepted' | 'rejected') => {
    if (!project) return;
    ensureActor(async (actor) => {
      try {
        const res = await api.resolveProposal(project.id, proposalId, status, actor);
        setProject(res.project);
        if (status === 'accepted') {
          setActiveSectionId(res.proposal.sectionId);
        }
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleCreateDecision = (e: React.FormEvent) => {
    e.preventDefault();
    if (!project || !decQuestion.trim()) return;
    const opts = decOptionsText
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (opts.length < 2) {
      setError('Enter at least 2 options (one per line).');
      return;
    }
    ensureActor(async (actor) => {
      try {
        const res = await api.addDecision(project.id, {
          question: decQuestion.trim(),
          context: decContext.trim() || undefined,
          options: opts,
          author: actor,
        });
        setProject(res.project);
        setShowNewDecision(false);
        setDecQuestion('');
        setDecContext('');
        setDecOptionsText('');
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleVoteDecision = (decisionId: string, optionId: string) => {
    if (!project) return;
    ensureActor(async (actor) => {
      try {
        const res = await api.voteDecisionOption(project.id, decisionId, optionId, actor);
        setProject(res.project);
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleResolveDecision = (decisionId: string, resolution: string) => {
    if (!project) return;
    ensureActor(async (actor) => {
      try {
        const res = await api.resolveDecision(project.id, decisionId, resolution, actor);
        setProject(res.project);
      } catch (err) {
        setError((err as Error).message);
      }
    });
  };

  const handleSendMessage = (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!project || !chatBody.trim()) return;
    const text = chatBody.trim();
    ensureActor(async (actor) => {
      setSendingChat(true);
      setChatBody('');
      try {
        await api.postMessage(project.id, {
          body: text,
          sectionRef: chatSectionRef || null,
          author: actor,
        });
        await loadProject();
      } catch (err) {
        setError((err as Error).message);
        setChatBody(text);
      } finally {
        setSendingChat(false);
      }
    });
  };

  const handleAiAssist = async (
    action: AiAssistAction,
    persona?: AiPersonaId,
    sectionOverride?: string,
  ) => {
    if (!project) return;
    setError(null);
    setAiThinking({ active: true, label: persona || action });
    try {
      const res = await api.aiAssist(project.id, {
        action,
        persona,
        sectionId: sectionOverride || activeSection?.id,
        modelTier: project.aiSettings.modelTier,
      });
      setProject(res.project);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setAiThinking({ active: false });
    }
  };

  const handleLaunchBuild = (e: React.FormEvent) => {
    e.preventDefault();
    if (!project) return;
    ensureActor(async (actor) => {
      setLaunchingBuild(true);
      setError(null);
      try {
        const res = await api.launchProjectBuild(project.id, {
          author: actor,
          stack: {
            ...project.stack,
            rustFrontendFramework: project.stack.frontend === 'rust' ? rustFrame : undefined,
          },
          modelTier: buildTier,
          customInstructions: buildNotes.trim() || undefined,
          autoStart: true,
        });
        setShowLaunchModal(false);
        navigate(
          `/jobs/${encodeURIComponent(res.workspace.id)}/${encodeURIComponent(res.job.id)}`,
        );
      } catch (err) {
        setError((err as Error).message);
      } finally {
        setLaunchingBuild(false);
      }
    });
  };

  if (loading) {
    return (
      <div className="rounded-lg border border-line bg-surface p-12 text-center text-sm text-ink-muted">
        Loading project studio...
      </div>
    );
  }

  if (!project) {
    return (
      <div className="rounded-lg border border-danger-border bg-surface p-8 text-center space-y-3">
        <p className="text-sm text-danger">{error || 'Project not found'}</p>
        <Link to="/projects" className="text-xs text-accent underline">
          Back to Collaborative Projects
        </Link>
      </div>
    );
  }

  const openProposalsCount = project.proposals.filter((p) => p.status === 'open').length;
  const openDecisionsCount = project.decisions.filter((d) => d.status === 'open').length;
  const humanMembers = project.members.filter((m) => m.kind === 'human');

  return (
    <div className="space-y-4">
      {/* Studio Top Bar */}
      <div className="rounded-lg border border-line border-t-[3px] border-t-moss bg-surface p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
              <Link
                to="/projects"
                className="inline-flex items-center gap-1 hover:text-accent transition"
              >
                <ArrowLeft className="h-3.5 w-3.5" /> Projects
              </Link>
              <span>/</span>
              <span className="text-accent font-medium">{project.domain}</span>
            </div>
            <h1 className="text-lg sm:text-xl font-semibold text-ink tracking-tight">
              {project.name}
            </h1>
            {project.summary && (
              <p className="text-xs text-ink-muted max-w-3xl">{project.summary}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Cumulative AI Cost */}
            <span
              title={`${project.aiUsage.tokens.toLocaleString()} tokens across ${project.aiUsage.calls} AI turns`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-accent-border bg-accent-soft px-2.5 py-1.5 text-xs font-mono text-accent"
            >
              <Coins className="h-3.5 w-3.5" />
              {formatCost(project.aiUsage.estimatedCostUsd)}
              <span className="text-ink-muted">
                · {(project.aiUsage.tokens / 1000).toFixed(1)}k tok
              </span>
            </span>

            <button
              type="button"
              onClick={() => void handleCopyInvite()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-subtle hover:border-line-strong px-3 py-1.5 text-xs font-medium text-ink transition cursor-pointer"
            >
              {copiedInvite ? (
                <>
                  <Check className="h-3.5 w-3.5 text-success" /> Copied Link
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5 text-accent" /> Invite Link
                </>
              )}
            </button>

            <a
              href={`/api/projects/${encodeURIComponent(project.id)}/export.md`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface-subtle hover:border-line-strong px-3 py-1.5 text-xs font-medium text-ink transition"
            >
              <Download className="h-3.5 w-3.5" /> Export .md
            </a>

            <button
              type="button"
              onClick={() => setShowLaunchModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover px-3.5 py-1.5 text-xs font-medium text-white transition cursor-pointer"
            >
              <Rocket className="h-3.5 w-3.5" /> Launch Factory Build
            </button>
          </div>
        </div>

        {/* Stack, Status & Contributors Strip */}
        <div className="pt-3 border-t border-line-subtle flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-subtle px-2.5 py-1">
              <Layers className="h-3.5 w-3.5 text-moss" />
              <span className="text-ink-muted">Frontend:</span>
              <select
                value={project.stack.frontend}
                onChange={(e) =>
                  void handlePatchMeta({
                    stack: { ...project.stack, frontend: e.target.value as FrontendStack },
                  })
                }
                className="bg-transparent text-ink font-medium focus:outline-none"
              >
                {(meta?.frontends || []).map((f) => (
                  <option key={f.id} value={f.id} className="bg-surface text-ink">
                    {f.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-subtle px-2.5 py-1">
              <span className="text-ink-muted">Backend:</span>
              <select
                value={project.stack.backend}
                onChange={(e) =>
                  void handlePatchMeta({
                    stack: { ...project.stack, backend: e.target.value as BackendStack },
                  })
                }
                className="bg-transparent text-accent font-medium focus:outline-none"
              >
                {(meta?.backends || []).map((b) => (
                  <option key={b.id} value={b.id} className="bg-surface text-ink">
                    {b.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="inline-flex items-center gap-1.5 rounded-md border border-line bg-surface-subtle px-2.5 py-1">
              <span className="text-ink-muted">Stage:</span>
              <select
                value={project.status}
                onChange={(e) =>
                  void handlePatchMeta({ status: e.target.value as ProjectStatus })
                }
                className="bg-transparent text-ink font-medium focus:outline-none"
              >
                <option value="ideation" className="bg-surface text-ink">
                  Ideation
                </option>
                <option value="spec-review" className="bg-surface text-ink">
                  Spec Review
                </option>
                <option value="ready-to-build" className="bg-surface text-ink">
                  Ready to Build
                </option>
                <option value="building" className="bg-surface text-ink">
                  Building
                </option>
                <option value="built" className="bg-surface text-ink">
                  Built
                </option>
              </select>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="text-ink-muted inline-flex items-center gap-1">
              <Users className="h-3.5 w-3.5" /> Experts:
            </span>
            {humanMembers.map((m) => (
              <span
                key={m.id}
                title={m.role}
                className="rounded-full border border-line bg-surface-subtle px-2.5 py-0.5 text-ink"
              >
                {m.name}
                <span className="text-ink-muted ml-1">· {m.role}</span>
              </span>
            ))}
            {project.linkedJobs.slice(0, 2).map((lj) => (
              <Link
                key={lj.jobId}
                to={`/jobs/${encodeURIComponent(lj.workspaceId)}/${encodeURIComponent(lj.jobId)}`}
                className="inline-flex items-center gap-1 rounded-full border border-moss-border bg-moss-soft px-2.5 py-0.5 font-mono text-success hover:opacity-90"
              >
                <Play className="h-2.5 w-2.5" /> Build {lj.jobId.slice(0, 14)}
              </Link>
            ))}
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-danger-border bg-danger-soft px-4 py-2.5 text-xs text-danger flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-danger cursor-pointer">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Dual-Pane Studio */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT PANE: Living Spec Studio (7 cols) */}
        <div className="lg:col-span-7 rounded-lg border border-line bg-surface overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-line bg-surface-subtle">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setLeftTab('spec')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  leftTab === 'spec'
                    ? 'bg-moss text-white'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Living Spec ({orderedSections.length})
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('proposals')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  leftTab === 'proposals'
                    ? 'bg-moss text-white'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <GitPullRequest className="h-3.5 w-3.5" />
                Proposals
                {openProposalsCount > 0 && (
                  <span className="rounded-full bg-accent-soft border border-accent-border px-1.5 py-0.2 font-mono text-[10px] text-accent">
                    {openProposalsCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('decisions')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  leftTab === 'decisions'
                    ? 'bg-moss text-white'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Vote className="h-3.5 w-3.5" />
                Decisions
                {openDecisionsCount > 0 && (
                  <span className="rounded-full bg-warning-soft border border-warning-border px-1.5 py-0.2 font-mono text-[10px] text-warning">
                    {openDecisionsCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          {/* TAB 1: LIVING SPEC */}
          {leftTab === 'spec' && activeSection && (
            <div className="p-4 space-y-4">
              {/* Section Switcher Pills */}
              <div className="flex flex-wrap gap-1.5">
                {orderedSections.map((sec) => (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => {
                      setActiveSectionId(sec.id);
                      setEditingSection(false);
                      setShowHistory(false);
                    }}
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition cursor-pointer ${
                      sec.id === activeSection.id
                        ? 'border-moss bg-moss-soft text-ink'
                        : 'border-line bg-surface-subtle text-ink-muted hover:text-ink'
                    }`}
                  >
                    {sec.title}
                    <span className="ml-1 font-mono text-[10px] text-ink-faint">v{sec.version}</span>
                  </button>
                ))}
              </div>

              {/* Active Section Toolbar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-line-subtle">
                <div>
                  <h2 className="text-sm font-semibold text-ink">{activeSection.title}</h2>
                  <div className="text-[11px] text-ink-muted">
                    v{activeSection.version} · last updated by{' '}
                    <span className="text-ink font-medium">{activeSection.updatedBy.name}</span> (
                    {activeSection.updatedBy.role})
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleAiAssist('draft-patch', 'co-author', activeSection.id)}
                    disabled={aiThinking.active}
                    className="inline-flex items-center gap-1 rounded-md border border-accent-border bg-accent-soft hover:opacity-90 disabled:opacity-50 px-2.5 py-1 text-[11px] font-medium text-accent transition cursor-pointer"
                  >
                    <Sparkles className="h-3 w-3" /> Ask AI to Draft Patch
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      ensureActor(() => {
                        setPropContent(activeSection.content);
                        setShowNewProposal((v) => !v);
                      });
                    }}
                    className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-subtle hover:border-line-strong px-2.5 py-1 text-[11px] text-ink cursor-pointer"
                  >
                    <GitPullRequest className="h-3 w-3" /> Propose Change
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowHistory((v) => !v)}
                    className="inline-flex items-center gap-1 rounded-md border border-line bg-surface-subtle hover:border-line-strong px-2.5 py-1 text-[11px] text-ink cursor-pointer"
                  >
                    <History className="h-3 w-3" /> History ({sectionRevisions.length})
                  </button>
                  {!editingSection && (
                    <button
                      type="button"
                      onClick={handleStartEdit}
                      className="inline-flex items-center gap-1 rounded-md bg-moss hover:bg-moss-hover px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
                    >
                      <Edit3 className="h-3 w-3" /> Edit
                    </button>
                  )}
                </div>
              </div>

              {/* Propose Change Drawer */}
              {showNewProposal && (
                <form
                  onSubmit={handleCreateProposal}
                  className="rounded-lg border border-accent-border bg-surface-subtle p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-accent">
                      Propose Spec Edit for Review &amp; Voting
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowNewProposal(false)}
                      className="text-ink-muted hover:text-ink cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <input
                    type="text"
                    required
                    value={propSummary}
                    onChange={(e) => setPropSummary(e.target.value)}
                    placeholder="Short summary (e.g., Add S/4HANA ATP check step)"
                    className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-moss focus:outline-none"
                  />
                  <input
                    type="text"
                    value={propRationale}
                    onChange={(e) => setPropRationale(e.target.value)}
                    placeholder="Rationale for this change..."
                    className="w-full rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-ink focus:border-moss focus:outline-none"
                  />
                  <textarea
                    rows={8}
                    required
                    value={propContent}
                    onChange={(e) => setPropContent(e.target.value)}
                    className="w-full rounded-md border border-line bg-surface p-2.5 font-mono text-xs text-ink focus:border-moss focus:outline-none"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="submit"
                      className="rounded-md bg-accent hover:bg-accent-hover px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                    >
                      Submit Proposal
                    </button>
                  </div>
                </form>
              )}

              {/* Revision History Drawer */}
              {showHistory && (
                <div className="rounded-lg border border-line bg-surface-subtle p-3 space-y-2 max-h-60 overflow-y-auto">
                  <div className="text-xs font-semibold text-ink-secondary">Section Revision History</div>
                  {sectionRevisions.map((rev) => (
                    <div
                      key={rev.id}
                      className="flex items-center justify-between gap-2 rounded-md border border-line bg-surface px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-mono text-accent">v{rev.version}</span>{' '}
                        <span className="text-ink font-medium">{rev.summary}</span>
                        <div className="text-[11px] text-ink-muted">
                          {rev.author.name} · {new Date(rev.createdAt).toLocaleString()}
                        </div>
                      </div>
                      {rev.version !== activeSection.version && (
                        <button
                          type="button"
                          onClick={() => handleRestoreRevision(rev.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-line px-2 py-1 text-[11px] text-ink-secondary hover:bg-surface-subtle cursor-pointer"
                        >
                          <RotateCcw className="h-3 w-3" /> Restore
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Section Body or Inline Editor */}
              {editingSection ? (
                <div className="space-y-2.5">
                  <textarea
                    rows={16}
                    value={draftContent}
                    onChange={(e) => setDraftContent(e.target.value)}
                    className="w-full rounded-lg border border-line bg-surface-subtle p-3 font-mono text-xs text-ink focus:border-moss focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <input
                      type="text"
                      value={editSummary}
                      onChange={(e) => setEditSummary(e.target.value)}
                      placeholder="Edit summary (optional)"
                      className="flex-1 min-w-[200px] rounded-md border border-line bg-surface-subtle px-3 py-1.5 text-xs text-ink focus:border-moss focus:outline-none"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingSection(false)}
                        className="rounded-md border border-line px-3 py-1.5 text-xs text-ink-secondary hover:bg-surface-subtle cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingSection}
                        onClick={() => void handleSaveSection()}
                        className="rounded-md bg-moss hover:bg-moss-hover disabled:opacity-50 px-4 py-1.5 text-xs font-medium text-white cursor-pointer"
                      >
                        {savingSection ? 'Saving...' : 'Save Revision'}
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-line bg-surface-subtle p-4 text-sm overflow-x-auto">
                  <MarkdownView content={activeSection.content} />
                </div>
              )}
            </div>
          )}

          {/* TAB 2: PROPOSALS */}
          {leftTab === 'proposals' && (
            <div className="p-4 space-y-3 max-h-[75vh] overflow-y-auto">
              {project.proposals.length === 0 ? (
                <div className="py-10 text-center text-xs text-ink-muted space-y-2">
                  <p>No spec proposals yet.</p>
                  <p>
                    Click <strong className="text-ink">Ask AI to Draft Patch</strong> on any spec section or tag{' '}
                    <code className="font-mono">@ai</code> in the chat to propose concrete edits.
                  </p>
                </div>
              ) : (
                project.proposals.map((prop) => {
                  const hasVoted = prop.votes.includes(props.identity.id);
                  return (
                    <div
                      key={prop.id}
                      className="rounded-lg border border-line bg-surface-subtle p-4 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span
                              className={`rounded-full border px-2 py-0.5 font-mono font-semibold uppercase ${
                                prop.status === 'open'
                                  ? 'bg-accent-soft text-accent border-accent-border'
                                  : prop.status === 'accepted'
                                    ? 'bg-success-soft text-success border-success-border'
                                    : 'bg-chip text-ink-muted border-line'
                              }`}
                            >
                              {prop.status}
                            </span>
                            <span className="text-ink-muted">{prop.sectionTitle}</span>
                            <span className="text-ink-faint">·</span>
                            <span className="text-ink-secondary">
                              {prop.author.kind === 'ai' ? '✨ ' : ''}
                              {prop.author.name}
                            </span>
                          </div>
                          <h3 className="text-sm font-semibold text-ink mt-1">{prop.summary}</h3>
                          {prop.rationale && (
                            <p className="text-xs text-ink-muted mt-0.5">{prop.rationale}</p>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleVoteProposal(prop.id)}
                            className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-xs transition cursor-pointer ${
                              hasVoted
                                ? 'border-moss bg-moss-soft text-ink font-medium'
                                : 'border-line bg-surface text-ink-secondary hover:border-line-strong'
                            }`}
                          >
                            <ThumbsUp className="h-3 w-3" /> {prop.votes.length}
                          </button>

                          {prop.status === 'open' && (
                            <>
                              <button
                                type="button"
                                onClick={() => handleResolveProposal(prop.id, 'accepted')}
                                className="inline-flex items-center gap-1 rounded-md bg-moss hover:bg-moss-hover px-2.5 py-1 text-xs font-medium text-white cursor-pointer"
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" /> Accept into Spec
                              </button>
                              <button
                                type="button"
                                onClick={() => handleResolveProposal(prop.id, 'rejected')}
                                className="inline-flex items-center gap-1 rounded-md border border-line bg-surface hover:bg-chip px-2 py-1 text-xs text-ink-secondary cursor-pointer"
                              >
                                <XCircle className="h-3.5 w-3.5" /> Dismiss
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      <details className="rounded-md border border-line bg-surface p-2.5">
                        <summary className="cursor-pointer text-[11px] font-medium text-accent">
                          Preview proposed Markdown content
                        </summary>
                        <div className="mt-2 pt-2 border-t border-line-subtle text-xs">
                          <MarkdownView content={prop.proposedContent} />
                        </div>
                      </details>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {/* TAB 3: DECISIONS */}
          {leftTab === 'decisions' && (
            <div className="p-4 space-y-3 max-h-[75vh] overflow-y-auto">
              <div className="flex justify-between items-center gap-2">
                <span className="text-xs text-ink-muted">
                  Vote on open architectural &amp; domain questions to lock in engineering direction.
                </span>
                <button
                  type="button"
                  onClick={() => ensureActor(() => setShowNewDecision((v) => !v))}
                  className="inline-flex items-center gap-1 rounded-md bg-accent hover:bg-accent-hover px-3 py-1.5 text-xs font-medium text-white cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" /> Raise Decision
                </button>
              </div>

              {showNewDecision && (
                <form
                  onSubmit={handleCreateDecision}
                  className="rounded-lg border border-warning-border bg-warning-soft p-3.5 space-y-2.5"
                >
                  <input
                    type="text"
                    required
                    value={decQuestion}
                    onChange={(e) => setDecQuestion(e.target.value)}
                    placeholder="Question for the community..."
                    className="w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs text-ink"
                  />
                  <input
                    type="text"
                    value={decContext}
                    onChange={(e) => setDecContext(e.target.value)}
                    placeholder="Context / trade-off summary (optional)"
                    className="w-full rounded-md border border-line bg-surface px-3 py-1.5 text-xs text-ink"
                  />
                  <textarea
                    rows={3}
                    required
                    value={decOptionsText}
                    onChange={(e) => setDecOptionsText(e.target.value)}
                    placeholder="Options (one per line, at least 2)..."
                    className="w-full rounded-md border border-line bg-surface p-2.5 text-xs text-ink"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowNewDecision(false)}
                      className="rounded-md border border-line bg-surface px-3 py-1 text-xs text-ink-secondary cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="rounded-md bg-accent hover:bg-accent-hover px-3 py-1 text-xs font-medium text-white cursor-pointer"
                    >
                      Create Vote
                    </button>
                  </div>
                </form>
              )}

              {project.decisions.map((dec) => (
                <div
                  key={dec.id}
                  className="rounded-lg border border-line bg-surface-subtle p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <span
                        className={`inline-block rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase mb-1 ${
                          dec.status === 'open'
                            ? 'bg-warning-soft text-warning border-warning-border'
                            : 'bg-success-soft text-success border-success-border'
                        }`}
                      >
                        {dec.status}
                      </span>
                      <h3 className="text-sm font-semibold text-ink">{dec.question}</h3>
                      {dec.context && <p className="text-xs text-ink-muted mt-0.5">{dec.context}</p>}
                    </div>
                  </div>

                  {dec.resolution ? (
                    <div className="rounded-md border border-success-border bg-success-soft px-3 py-2 text-xs text-success">
                      <strong>Resolved:</strong> {dec.resolution}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {dec.options.map((opt) => {
                        const voted = opt.votes.includes(props.identity.id);
                        return (
                          <div
                            key={opt.id}
                            className="flex items-center justify-between gap-2 rounded-md border border-line bg-surface px-3 py-2 text-xs"
                          >
                            <button
                              type="button"
                              onClick={() => handleVoteDecision(dec.id, opt.id)}
                              className="flex-1 text-left flex items-center gap-2 cursor-pointer"
                            >
                              <span
                                className={`inline-flex items-center justify-center rounded px-2 py-0.5 font-mono text-[11px] font-semibold border ${
                                  voted
                                    ? 'border-moss bg-moss-soft text-ink'
                                    : 'border-line bg-chip text-ink-muted'
                                }`}
                              >
                                {opt.votes.length}
                              </span>
                              <span className="text-ink-secondary">{opt.label}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleResolveDecision(dec.id, opt.label)}
                              className="text-[11px] text-success hover:bg-success-soft px-2 py-0.5 rounded border border-success-border cursor-pointer"
                            >
                              Lock Decision
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* RIGHT PANE: Live Community & AI Room (5 cols) */}
        <div className="lg:col-span-5 rounded-lg border border-line bg-surface flex flex-col h-[78vh] overflow-hidden">
          {/* AI Control Strip */}
          <div className="p-3.5 border-b border-line bg-surface-subtle space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                <Bot className="h-4 w-4 text-accent" /> Community &amp; AI Room
              </div>

              <div className="flex items-center gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() =>
                    void handlePatchMeta({
                      aiSettings: {
                        modelTier: project.aiSettings.modelTier === 'pro' ? 'fast' : 'pro',
                      },
                    })
                  }
                  className="rounded-md border border-line bg-surface px-2 py-1 font-mono text-ink-secondary hover:border-line-strong cursor-pointer"
                  title="Switch Gemini model tier for this community room"
                >
                  {project.aiSettings.modelTier === 'pro' ? 'Neon Pro' : 'Hydrogen Fast'}
                </button>

                <button
                  type="button"
                  onClick={() =>
                    void handlePatchMeta({
                      aiSettings: { autoReply: !project.aiSettings.autoReply },
                    })
                  }
                  className={`rounded-md border px-2 py-1 font-medium transition cursor-pointer ${
                    project.aiSettings.autoReply
                      ? 'border-success-border bg-success-soft text-success'
                      : 'border-line bg-surface text-ink-muted'
                  }`}
                >
                  Auto-Reply: {project.aiSettings.autoReply ? 'ON' : 'OFF'}
                </button>
              </div>
            </div>

            {/* AI Quick Actions */}
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                disabled={aiThinking.active}
                onClick={() => void handleAiAssist('brainstorm', 'co-author')}
                className="rounded-md border border-line bg-surface hover:border-moss disabled:opacity-50 px-2.5 py-1 text-[11px] font-medium text-ink transition cursor-pointer"
              >
                Brainstorm
              </button>
              <button
                type="button"
                disabled={aiThinking.active}
                onClick={() => void handleAiAssist('sap-expert', 'sap-expert')}
                className="rounded-md border border-warning-border bg-warning-soft hover:opacity-90 disabled:opacity-50 px-2.5 py-1 text-[11px] font-medium text-warning transition cursor-pointer"
              >
                SAP Expert
              </button>
              <button
                type="button"
                disabled={aiThinking.active}
                onClick={() => void handleAiAssist('critique', 'challenger')}
                className="rounded-md border border-accent-border bg-accent-soft hover:opacity-90 disabled:opacity-50 px-2.5 py-1 text-[11px] font-medium text-accent transition cursor-pointer"
              >
                Critique Gaps
              </button>
              <button
                type="button"
                disabled={aiThinking.active}
                onClick={() => void handleAiAssist('draft-patch', 'architect')}
                className="rounded-md border border-success-border bg-success-soft hover:opacity-90 disabled:opacity-50 px-2.5 py-1 text-[11px] font-medium text-success transition cursor-pointer"
              >
                Architect Patch
              </button>
            </div>
          </div>

          {/* Messages Feed */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-3">
            {project.messages.map((msg) => {
              const isAi = msg.author.kind === 'ai';
              const attachedProp = msg.proposalId
                ? project.proposals.find((p) => p.id === msg.proposalId)
                : null;

              return (
                <div
                  key={msg.id}
                  className={`rounded-lg border p-3 space-y-2 ${
                    isAi
                      ? 'border-moss-border bg-moss-soft'
                      : 'border-line bg-surface-subtle'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`font-semibold ${isAi ? 'text-accent' : 'text-ink'}`}
                      >
                        {isAi ? '✨ ' : ''}
                        {msg.author.name}
                      </span>
                      <span className="rounded-full border border-line bg-chip px-2 py-0.2 text-[10px] text-ink-secondary">
                        {msg.author.role}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-ink-muted font-mono text-[10px]">
                      {msg.model && <span className="text-ink-secondary">{msg.model}</span>}
                      {msg.estimatedCostUsd ? (
                        <span className="text-accent">{formatCost(msg.estimatedCostUsd)}</span>
                      ) : null}
                      <span>{new Date(msg.createdAt).toLocaleTimeString()}</span>
                    </div>
                  </div>

                  <div className="text-xs text-ink-secondary leading-relaxed">
                    <MarkdownView content={msg.body} />
                  </div>

                  {/* Inline 1-Click Spec Proposal Banner */}
                  {attachedProp && (
                    <div className="rounded-md border border-accent-border bg-surface p-2.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px]">
                        <div className="font-semibold text-ink">
                          Proposal for {attachedProp.sectionTitle}: {attachedProp.summary}
                        </div>
                        <div className="text-ink-muted">Status: {attachedProp.status}</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setLeftTab('proposals')}
                          className="rounded border border-line bg-surface-subtle px-2 py-1 text-[11px] text-ink-secondary hover:text-ink cursor-pointer"
                        >
                          Inspect
                        </button>
                        {attachedProp.status === 'open' && (
                          <button
                            type="button"
                            onClick={() => handleResolveProposal(attachedProp.id, 'accepted')}
                            className="rounded bg-moss hover:bg-moss-hover px-2.5 py-1 text-[11px] font-medium text-white cursor-pointer"
                          >
                            Accept into Spec
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            {aiThinking.active && (
              <div className="rounded-lg border border-accent-border bg-accent-soft px-3 py-2 text-xs text-accent animate-pulse flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5" />
                <span>{aiThinking.label || 'Gemini AI'} is formulating ideas &amp; spec suggestions...</span>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          {/* Composer */}
          <form
            onSubmit={handleSendMessage}
            className="p-3 border-t border-line bg-surface-subtle space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-1">
                {['@ai', '@sap-expert', '@architect', '@challenger'].map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    onClick={() =>
                      setChatBody((b) => (b.includes(tag) ? b : `${tag} ${b}`.trimStart()))
                    }
                    className="rounded border border-line bg-surface hover:border-accent px-1.5 py-0.5 font-mono text-accent cursor-pointer"
                  >
                    {tag}
                  </button>
                ))}
              </div>
              <select
                value={chatSectionRef}
                onChange={(e) => setChatSectionRef(e.target.value)}
                className="rounded border border-line bg-surface px-2 py-0.5 text-[11px] text-ink-secondary"
              >
                <option value="">General thread</option>
                {orderedSections.map((s) => (
                  <option key={s.id} value={s.id}>
                    Re: {s.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex gap-2">
              <textarea
                rows={2}
                value={chatBody}
                onChange={(e) => setChatBody(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                placeholder="Share domain requirements or tag @sap-expert / @ai to invite Gemini into the thread (Ctrl+Enter to send)..."
                className="flex-1 rounded-lg border border-line bg-surface px-3 py-2 text-xs text-ink placeholder:text-ink-faint focus:border-moss focus:outline-none"
              />
              <button
                type="submit"
                disabled={sendingChat || !chatBody.trim()}
                className="self-end inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 px-3.5 py-2.5 text-xs font-medium text-white transition cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Launch Factory Build Modal */}
      {showLaunchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="w-full max-w-lg rounded-lg border border-line bg-surface overflow-hidden">
            <div className="flex items-center justify-between px-5 py-4 border-b border-line bg-surface-subtle">
              <div className="flex items-center gap-2">
                <Rocket className="h-4 w-4 text-accent" />
                <h2 className="text-sm font-semibold text-ink">Launch Software Factory Build</h2>
              </div>
              <button
                type="button"
                onClick={() => setShowLaunchModal(false)}
                className="rounded-md p-1 text-ink-muted hover:bg-chip hover:text-ink cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleLaunchBuild} className="p-5 space-y-4 text-xs">
              <p className="text-ink-secondary">
                The Factory will freeze the current community spec (<code className="font-mono">COLLABORATIVE_SPEC.md</code>)
                and <code className="font-mono">DECISIONS.md</code>, run Intake → Design → Spec → Grill → Build → Gate →
                Specialist Review, and produce the complete generated repository.
              </p>

              <div className="rounded-md border border-line bg-surface-subtle p-3 space-y-1">
                <div className="text-ink-muted">Selected Stack</div>
                <div className="text-sm font-semibold text-ink">
                  {meta?.frontends.find((f) => f.id === project.stack.frontend)?.label ||
                    project.stack.frontend}{' '}
                  +{' '}
                  {meta?.backends.find((b) => b.id === project.stack.backend)?.label ||
                    project.stack.backend}
                </div>
              </div>

              {project.stack.frontend === 'rust' && (
                <div>
                  <label className="block font-medium text-ink-secondary mb-1">
                    Rust Frontend Delivery Mode
                  </label>
                  <select
                    value={rustFrame}
                    onChange={(e) => setRustFrame(e.target.value as 'leptos' | 'tauri')}
                    className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-ink"
                  >
                    <option value="leptos">Leptos + Trunk WASM SPA (Live Preview)</option>
                    <option value="tauri">Tauri v2 Native Desktop App</option>
                  </select>
                </div>
              )}

              <div>
                <label className="block font-medium text-ink-secondary mb-1">Builder Model Tier</label>
                <select
                  value={buildTier}
                  onChange={(e) => setBuildTier(e.target.value as 'pro' | 'fast')}
                  className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-ink"
                >
                  <option value="pro">Pro ({meta?.defaults.modelPro || 'gemini-4-neon'})</option>
                  <option value="fast">Fast ({meta?.defaults.modelFast || 'gemini-4-hydrogen'})</option>
                </select>
              </div>

              <div>
                <label className="block font-medium text-ink-secondary mb-1">
                  Additional Build Notes (optional)
                </label>
                <textarea
                  rows={3}
                  value={buildNotes}
                  onChange={(e) => setBuildNotes(e.target.value)}
                  placeholder="Any final priority instructions for the Factory pipeline..."
                  className="w-full rounded-lg border border-line bg-surface-subtle p-2.5 text-ink placeholder:text-ink-faint"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLaunchModal(false)}
                  className="rounded-lg border border-line bg-surface px-3.5 py-2 text-ink-secondary hover:bg-surface-subtle cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={launchingBuild}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 px-4 py-2 font-medium text-white cursor-pointer"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  {launchingBuild ? 'Launching Pipeline...' : 'Start Factory Pipeline'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
