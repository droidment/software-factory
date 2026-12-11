import { useEffect, useState } from 'react';
import { BrowserRouter, Link, NavLink, Route, Routes } from 'react-router-dom';
import { Factory, Flame, Plus, ShieldCheck, Sparkles, UserCheck, Users } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { IdentityModal } from './components/IdentityModal';
import { api } from './lib/api';
import { loadIdentity, saveIdentity } from './lib/identity';
import { useTheme } from './lib/theme';
import type { AuthorIdentity, HealthResponse } from './lib/types';
import { FactoryFloorPage } from './pages/FactoryFloorPage';
import { GovernancePage } from './pages/GovernancePage';
import { JobWorkbenchPage } from './pages/JobWorkbenchPage';
import { NewJobPage } from './pages/NewJobPage';
import { ProjectStudioPage } from './pages/ProjectStudioPage';
import { ProjectsPage } from './pages/ProjectsPage';

export function App() {
  const { theme, setTheme } = useTheme();
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [identityState, setIdentityState] = useState(() => loadIdentity());
  const [showIdentityModal, setShowIdentityModal] = useState(false);
  const [pendingAfterIdentity, setPendingAfterIdentity] = useState<
    ((id: AuthorIdentity) => void) | null
  >(null);

  const requireIdentity = (onReady?: (id: AuthorIdentity) => void) => {
    setPendingAfterIdentity(() => onReady || null);
    setShowIdentityModal(true);
  };

  const handleSaveIdentity = (name: string, role: string) => {
    const saved = saveIdentity(name, role);
    setIdentityState(saved);
    setShowIdentityModal(false);
    const cb = pendingAfterIdentity;
    setPendingAfterIdentity(null);
    if (cb) cb(saved.identity);
  };

  useEffect(() => {
    const refresh = () => {
      api.getHealth().then(setHealth).catch(() => {});
    };
    refresh();
    const timer = setInterval(refresh, 15_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <BrowserRouter>
      <div className="min-h-screen bg-canvas text-ink flex flex-col">
        {/* Top Navigation */}
        <header className="sticky top-0 z-30 border-b border-header-border bg-header text-header-ink">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
            <div className="flex items-center gap-5 min-w-0">
              <Link to="/" className="flex items-center gap-2.5 group shrink-0">
                <div className="h-8 w-8 rounded-md bg-accent flex items-center justify-center">
                  <Factory className="h-4 w-4 text-white" />
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold tracking-tight text-header-ink group-hover:text-white transition">
                    Software Factory
                  </span>
                  <span className="hidden lg:inline-flex items-center gap-1 rounded border border-header-control-border bg-header-control px-2 py-0.5 font-mono text-[10px] font-medium text-header-ink-muted">
                    <Flame className="h-2.5 w-2.5 text-accent" /> SAPUI5 → Rust
                  </span>
                </div>
              </Link>

              <nav className="flex items-center gap-1 overflow-x-auto">
                <NavLink
                  to="/"
                  end
                  className={({ isActive }) =>
                    `rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition ${
                      isActive
                        ? 'bg-header-control border border-header-control-border text-header-ink'
                        : 'border border-transparent text-header-ink-muted hover:text-header-ink'
                    }`
                  }
                >
                  Factory Floor
                </NavLink>
                <NavLink
                  to="/projects"
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition ${
                      isActive
                        ? 'bg-header-control border border-header-control-border text-header-ink'
                        : 'border border-transparent text-header-ink-muted hover:text-header-ink'
                    }`
                  }
                >
                  <Users className="h-3.5 w-3.5" /> Projects
                </NavLink>
                <NavLink
                  to="/new"
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition ${
                      isActive
                        ? 'bg-header-control border border-header-control-border text-header-ink'
                        : 'border border-transparent text-header-ink-muted hover:text-header-ink'
                    }`
                  }
                >
                  <Plus className="h-3.5 w-3.5" /> New Job
                </NavLink>
                <NavLink
                  to="/governance"
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1 rounded-md px-2.5 py-1.5 text-xs font-medium whitespace-nowrap transition ${
                      isActive
                        ? 'bg-header-control border border-header-control-border text-header-ink'
                        : 'border border-transparent text-header-ink-muted hover:text-header-ink'
                    }`
                  }
                >
                  <ShieldCheck className="h-3.5 w-3.5" /> Governance
                </NavLink>
              </nav>
            </div>

            <div className="flex items-center gap-2 text-xs shrink-0">
              <button
                type="button"
                onClick={() => requireIdentity()}
                title="Set your display name and expertise role"
                className="inline-flex items-center gap-1.5 rounded-md border border-header-control-border bg-header-control hover:border-header-ink-muted px-2.5 py-1.5 text-xs font-medium text-header-ink transition cursor-pointer"
              >
                <UserCheck className="h-3.5 w-3.5 text-header-ink-muted" />
                <span>{identityState.identity.name}</span>
              </button>

              <div
                role="group"
                aria-label="Theme switcher"
                className="inline-flex items-center rounded-md border border-header-control-border bg-header-control p-0.5 font-mono text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => setTheme('cream')}
                  className={`rounded px-2.5 py-1 transition cursor-pointer ${
                    theme === 'cream'
                      ? 'bg-[#FCFBF8] text-[#1C211E] font-medium'
                      : 'text-header-ink-muted hover:text-header-ink'
                  }`}
                >
                  Cream Canvas
                </button>
                <button
                  type="button"
                  onClick={() => setTheme('moss')}
                  className={`rounded px-2.5 py-1 transition cursor-pointer ${
                    theme === 'moss'
                      ? 'bg-[#35523F] text-[#F2EFE7] font-medium'
                      : 'text-header-ink-muted hover:text-header-ink'
                  }`}
                >
                  Moss Dark
                </button>
              </div>

              <span
                title={
                  health?.vertex.configured
                    ? `Vertex AI: ${health.vertex.projectId} (${health.vertex.location})`
                    : 'Set GCP_PROJECT_ID for Vertex AI'
                }
                className="hidden xl:inline-flex items-center gap-1.5 rounded-md border border-header-control-border bg-header-control px-2.5 py-1.5 font-mono text-[11px] text-header-ink-muted"
              >
                <Sparkles className="h-3 w-3 text-accent" />
                {health?.vertex.configured
                  ? `Vertex: ${health.vertex.projectId}`
                  : 'Vertex: Unconfigured'}
              </span>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main className="flex-1 mx-auto w-full max-w-7xl px-4 sm:px-6 py-7">
          <ErrorBoundary>
            <Routes>
              <Route path="/" element={<FactoryFloorPage health={health} />} />
              <Route
                path="/projects"
                element={
                  <ProjectsPage
                    identity={identityState.identity}
                    identityConfigured={identityState.configured}
                    onRequireIdentity={requireIdentity}
                  />
                }
              />
              <Route
                path="/projects/:projectId"
                element={
                  <ProjectStudioPage
                    identity={identityState.identity}
                    identityConfigured={identityState.configured}
                    onRequireIdentity={requireIdentity}
                  />
                }
              />
              <Route path="/new" element={<NewJobPage />} />
              <Route path="/jobs/:workspaceId/:jobId" element={<JobWorkbenchPage />} />
              <Route path="/governance" element={<GovernancePage health={health} />} />
            </Routes>
          </ErrorBoundary>
        </main>
        {showIdentityModal && (
          <IdentityModal
            initial={identityState.identity}
            onSave={handleSaveIdentity}
            onClose={() => {
              setShowIdentityModal(false);
              setPendingAfterIdentity(null);
            }}
          />
        )}
      </div>
    </BrowserRouter>
  );
}

export default App;
