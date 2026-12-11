import { useState } from 'react';
import { ExternalLink, GitBranch, GitPullRequest, Loader2, X } from 'lucide-react';
import { api } from '../lib/api';

export function ExportGitHubModal({
  workspaceId,
  jobId,
  defaultName,
  defaultTitle,
  onClose,
}: {
  workspaceId: string;
  jobId: string;
  defaultName: string;
  defaultTitle: string;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<'new-repo' | 'pr'>('new-repo');
  const [repoName, setRepoName] = useState(`${defaultName}-rust`.replace(/[^a-zA-Z0-9._-]/g, '-'));
  const [visibility, setVisibility] = useState<'private' | 'public'>('private');
  const [targetRepoUrl, setTargetRepoUrl] = useState('');
  const [branchName, setBranchName] = useState(`factory/${jobId}`);
  const [token, setToken] = useState('');
  const [prTitle, setPrTitle] = useState(defaultTitle);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [resultUrl, setResultUrl] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const res = await api.exportGitHub(workspaceId, jobId, {
        mode,
        repoName: mode === 'new-repo' ? repoName : undefined,
        visibility: mode === 'new-repo' ? visibility : undefined,
        targetRepoUrl: mode === 'pr' ? targetRepoUrl : undefined,
        branchName: mode === 'pr' ? branchName : undefined,
        token: token.trim() || undefined,
        prTitle,
      });
      setResultUrl(res.url);
    } catch (error) {
      setErr((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="w-full max-w-lg rounded-lg border border-line bg-surface overflow-hidden">
        <div className="flex items-center justify-between border-b border-line bg-surface-subtle px-5 py-3.5">
          <h3 className="text-sm font-semibold text-ink flex items-center gap-2">
            <GitPullRequest className="h-4 w-4 text-accent" />
            Push Generated Rust App to GitHub
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-md p-1 text-ink-muted hover:bg-chip hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={submit} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('new-repo')}
              className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer transition ${
                mode === 'new-repo'
                  ? 'border-moss bg-moss-soft text-ink'
                  : 'border-line bg-surface-subtle text-ink-muted'
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" /> Create New Repo
            </button>
            <button
              type="button"
              onClick={() => setMode('pr')}
              className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer transition ${
                mode === 'pr'
                  ? 'border-moss bg-moss-soft text-ink'
                  : 'border-line bg-surface-subtle text-ink-muted'
              }`}
            >
              <GitPullRequest className="h-3.5 w-3.5" /> Open PR on Existing Repo
            </button>
          </div>

          {mode === 'new-repo' ? (
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label className="block text-xs font-medium text-ink-muted mb-1">Repository Name</label>
                <input
                  value={repoName}
                  onChange={(e) => setRepoName(e.target.value)}
                  required
                  className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink focus:border-moss focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Visibility</label>
                <select
                  value={visibility}
                  onChange={(e) => setVisibility(e.target.value as 'private' | 'public')}
                  className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink focus:border-moss focus:outline-none"
                >
                  <option value="private">Private</option>
                  <option value="public">Public</option>
                </select>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Target GitHub Repo URL</label>
                <input
                  value={targetRepoUrl}
                  onChange={(e) => setTargetRepoUrl(e.target.value)}
                  placeholder="https://github.com/org/repo"
                  required
                  className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink focus:border-moss focus:outline-none"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Branch Name</label>
                  <input
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    required
                    className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink focus:border-moss focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">PR Title</label>
                  <input
                    value={prTitle}
                    onChange={(e) => setPrTitle(e.target.value)}
                    required
                    className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink focus:border-moss focus:outline-none"
                  />
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-ink-muted mb-1">
              GitHub Personal Access Token (optional if server GITHUB_TOKEN is set)
            </label>
            <input
              type="password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="ghp_..."
              className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink focus:border-moss focus:outline-none"
            />
          </div>

          {err && (
            <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger">
              {err}
            </div>
          )}

          {resultUrl && (
            <div className="rounded-lg border border-success-border bg-success-soft px-3 py-2.5 text-xs text-success flex items-center justify-between gap-2">
              <span>Exported successfully!</span>
              <a
                href={resultUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 font-semibold underline"
              >
                Open on GitHub <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-subtle cursor-pointer"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 px-4 py-2 text-xs font-medium text-white cursor-pointer"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {mode === 'new-repo' ? 'Create & Push Repo' : 'Push & Open PR'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
