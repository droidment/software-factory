import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CheckCircle2,
  Code2,
  Database,
  FileArchive,
  GitBranch,
  Layers,
  Loader2,
  Rocket,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { api } from '../lib/api';
import type {
  JobLaunchOptions,
  ModelPriceRate,
  ODataMode,
  RecipeDefinition,
  RecipeId,
  RustFrameworkId,
  RustTargetId,
  RustTargetMeta,
  SapUi5Inventory,
} from '../lib/types';

export function NewJobPage() {
  const navigate = useNavigate();
  const [recipes, setRecipes] = useState<RecipeDefinition[]>([]);
  const [rustTargets, setRustTargets] = useState<RustTargetMeta[]>([]);
  const [recipeId, setRecipeId] = useState<RecipeId>('sapui5-to-rust');
  const [sourceTab, setSourceTab] = useState<'zip' | 'git'>('zip');

  const [gitUrl, setGitUrl] = useState('');
  const [gitBranch, setGitBranch] = useState('');
  const [gitToken, setGitToken] = useState('');

  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeErr, setAnalyzeErr] = useState<string | null>(null);
  const [stagingId, setStagingId] = useState<string | null>(null);
  const [sourceName, setSourceName] = useState('');
  const [inventory, setInventory] = useState<SapUi5Inventory | null>(null);

  const [rustTarget, setRustTarget] = useState<RustTargetId>('wasm-spa');
  const [rustFramework, setRustFramework] = useState<RustFrameworkId>('leptos');
  const [odataMode, setOdataMode] = useState<ODataMode>('mock-and-proxy');
  const [customTitle, setCustomTitle] = useState('');
  const [customInstructions, setCustomInstructions] = useState('');
  const [planReview, setPlanReview] = useState<'high-pain' | 'always' | 'never'>('high-pain');
  const [specReview, setSpecReview] = useState(true);
  const [autoMerge, setAutoMerge] = useState(false);
  const [modelFast, setModelFast] = useState('gemini-4-hydrogen');
  const [modelPro, setModelPro] = useState('gemini-4-neon');
  const [pricing, setPricing] = useState<Record<string, ModelPriceRate>>({});

  const [launching, setLaunching] = useState(false);
  const [launchErr, setLaunchErr] = useState<string | null>(null);

  useEffect(() => {
    api
      .getRecipes()
      .then((res) => {
        setRecipes(res.recipes);
        setRustTargets(res.rustTargets);
        if (res.pricing) setPricing(res.pricing);
        setModelFast(res.defaults.modelFast);
        setModelPro(res.defaults.modelPro);
      })
      .catch(() => {});
  }, []);

  const currentTargetMeta = rustTargets.find((t) => t.id === rustTarget);

  const handleSelectTarget = (id: RustTargetId) => {
    setRustTarget(id);
    const meta = rustTargets.find((t) => t.id === id);
    if (meta) setRustFramework(meta.defaultFramework);
  };

  const handleZipFile = async (file: File) => {
    setAnalyzing(true);
    setAnalyzeErr(null);
    try {
      const res = await api.analyzeZip(file);
      setStagingId(res.stagingId);
      setSourceName(res.sourceName);
      setInventory(res.inventory);
    } catch (err) {
      setAnalyzeErr((err as Error).message);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleGitAnalyze = async () => {
    if (!gitUrl.trim()) return;
    setAnalyzing(true);
    setAnalyzeErr(null);
    try {
      const res = await api.analyzeGit({
        repoUrl: gitUrl.trim(),
        branch: gitBranch.trim() || undefined,
        token: gitToken.trim() || undefined,
      });
      setStagingId(res.stagingId);
      setSourceName(res.sourceName);
      setInventory(res.inventory);
    } catch (err) {
      setAnalyzeErr((err as Error).message);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleLaunch = async () => {
    if (!stagingId) return;
    setLaunching(true);
    setLaunchErr(null);
    try {
      const options: JobLaunchOptions = {
        recipeId,
        rustTarget,
        rustFramework,
        odataMode,
        customInstructions: customInstructions.trim() || undefined,
        planReview,
        specReview,
        autoMerge,
        modelFast,
        modelPro,
      };
      const res = await api.createJob({
        stagingId,
        name: sourceName || 'workspace',
        sourceType: sourceTab,
        repoUrl: sourceTab === 'git' ? gitUrl.trim() : undefined,
        branch: sourceTab === 'git' ? gitBranch.trim() || undefined : undefined,
        title: customTitle.trim() || undefined,
        description: recipeId === 'generic-software' ? customInstructions.trim() || undefined : undefined,
        autoStart: true,
        options,
      });
      navigate(`/jobs/${res.workspace.id}/${res.job.id}`);
    } catch (err) {
      setLaunchErr((err as Error).message);
    } finally {
      setLaunching(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">New Factory Job Studio</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Ingest a SAPUI5 archive or Git repository, inspect its static X-ray, choose your Rust target, and launch the Vertex AI pipeline.
        </p>
      </div>

      {/* Step 1: Recipe Picker */}
      <section className="rounded-lg border border-line bg-surface p-5 space-y-3">
        <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-accent">
          <span>Step 1</span> · <span>Select Factory Recipe</span>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          {recipes.map((r) => {
            const active = recipeId === r.id;
            return (
              <button
                key={r.id}
                type="button"
                onClick={() => setRecipeId(r.id)}
                className={`text-left rounded-lg border p-4 transition cursor-pointer ${
                  active
                    ? 'border-moss bg-moss-soft'
                    : 'border-line bg-surface-subtle hover:border-line-strong'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-ink">{r.name}</span>
                  {r.featured && (
                    <span className="rounded border border-accent-border bg-accent-soft px-2 py-0.5 font-mono text-[10px] font-semibold text-accent">
                      PRIMARY GOAL
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs font-medium text-accent">{r.tagline}</p>
                <p className="mt-1.5 text-xs text-ink-muted leading-relaxed">{r.description}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* Step 2: Source Ingestion */}
      <section className="rounded-lg border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-accent">
            <span>Step 2</span> · <span>Source Repository or ZIP Archive</span>
          </div>
          <div className="inline-flex rounded-lg border border-line bg-surface-subtle p-0.5">
            <button
              type="button"
              onClick={() => setSourceTab('zip')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition ${
                sourceTab === 'zip' ? 'bg-moss text-white' : 'text-ink-muted hover:text-ink'
              }`}
            >
              <FileArchive className="h-3.5 w-3.5" /> Upload .zip
            </button>
            <button
              type="button"
              onClick={() => setSourceTab('git')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium cursor-pointer transition ${
                sourceTab === 'git' ? 'bg-moss text-white' : 'text-ink-muted hover:text-ink'
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" /> Git Repo URL
            </button>
          </div>
        </div>

        {sourceTab === 'zip' ? (
          <label
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const f = e.dataTransfer.files[0];
              if (f) void handleZipFile(f);
            }}
            className="flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-line-strong hover:border-accent bg-surface-subtle p-8 text-center transition cursor-pointer"
          >
            <input
              type="file"
              accept=".zip"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleZipFile(f);
              }}
            />
            {analyzing ? (
              <Loader2 className="h-8 w-8 animate-spin text-accent" />
            ) : (
              <UploadCloud className="h-8 w-8 text-accent" />
            )}
            <p className="mt-3 text-sm font-medium text-ink">
              {analyzing
                ? 'Extracting and scanning archive...'
                : 'Drop your SAPUI5 or project .zip file here, or click to browse'}
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              Max 100 MB · Zip-slip protected · Runs instant static analysis before spending Gemini tokens
            </p>
          </label>
        ) : (
          <div className="grid gap-3 md:grid-cols-6">
            <div className="md:col-span-3">
              <label className="block text-xs font-medium text-ink-secondary mb-1">Repository URL</label>
              <input
                value={gitUrl}
                onChange={(e) => setGitUrl(e.target.value)}
                placeholder="https://github.com/org/sapui5-orders-app"
                className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink placeholder:text-ink-faint focus:border-moss focus:outline-none"
              />
            </div>
            <div className="md:col-span-1">
              <label className="block text-xs font-medium text-ink-secondary mb-1">Branch</label>
              <input
                value={gitBranch}
                onChange={(e) => setGitBranch(e.target.value)}
                placeholder="main"
                className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink placeholder:text-ink-faint focus:border-moss focus:outline-none"
              />
            </div>
            <div className="md:col-span-2 flex items-end gap-2">
              <div className="flex-1">
                <label className="block text-xs font-medium text-ink-secondary mb-1">PAT (private only)</label>
                <input
                  type="password"
                  value={gitToken}
                  onChange={(e) => setGitToken(e.target.value)}
                  placeholder="Optional"
                  className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink placeholder:text-ink-faint focus:border-moss focus:outline-none"
                />
              </div>
              <button
                type="button"
                disabled={analyzing || !gitUrl.trim()}
                onClick={handleGitAnalyze}
                className="rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 px-3.5 py-2 text-xs font-medium text-white cursor-pointer transition"
              >
                {analyzing ? 'Scanning...' : 'Clone & Scan'}
              </button>
            </div>
          </div>
        )}

        {analyzeErr && (
          <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger">
            {analyzeErr}
          </div>
        )}

        {/* Instant SAPUI5 X-Ray Preview */}
        {stagingId && inventory && (
          <div className="rounded-lg border border-success-border bg-success-soft p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-success" />
                <span className="text-sm font-semibold text-ink">
                  Staged: {sourceName}
                </span>
                <span className="rounded border border-line bg-surface px-2 py-0.5 font-mono text-[11px] text-ink">
                  {inventory.appId}
                </span>
              </div>
              <span className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-[11px] text-ink-secondary">
                Complexity: <b className="text-ink">{inventory.complexity}</b> · UI5 {inventory.ui5Version || 'n/a'}
              </span>
            </div>

            {recipeId === 'sapui5-to-rust' && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 text-xs">
                <div className="rounded-md border border-line bg-surface p-2.5">
                  <div className="flex items-center gap-1.5 text-ink-muted">
                    <Layers className="h-3.5 w-3.5 text-accent" /> Views &amp; Fragments
                  </div>
                  <div className="mt-1 text-lg font-semibold text-ink font-mono">
                    {inventory.views.length}
                  </div>
                </div>
                <div className="rounded-md border border-line bg-surface p-2.5">
                  <div className="flex items-center gap-1.5 text-ink-muted">
                    <Code2 className="h-3.5 w-3.5 text-ink-muted" /> Controllers
                  </div>
                  <div className="mt-1 text-lg font-semibold text-ink font-mono">
                    {inventory.controllers.length}
                  </div>
                </div>
                <div className="rounded-md border border-line bg-surface p-2.5">
                  <div className="flex items-center gap-1.5 text-ink-muted">
                    <Database className="h-3.5 w-3.5 text-accent" /> OData Entities
                  </div>
                  <div className="mt-1 text-lg font-semibold text-ink font-mono">
                    {inventory.entities.length}
                  </div>
                </div>
                <div className="rounded-md border border-line bg-surface p-2.5">
                  <div className="flex items-center gap-1.5 text-ink-muted">
                    <Sparkles className="h-3.5 w-3.5 text-success" /> Routes / i18n Keys
                  </div>
                  <div className="mt-1 text-lg font-semibold text-ink font-mono">
                    {inventory.routes.length} / {inventory.i18nKeyCount}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Step 3: Target & Factory Options */}
      <section className="rounded-lg border border-line bg-surface p-5 space-y-5">
        <div className="flex items-center gap-2 font-mono text-xs font-semibold uppercase tracking-wider text-accent">
          <span>Step 3</span> · <span>Target &amp; Pipeline Configuration</span>
        </div>

        {recipeId === 'sapui5-to-rust' ? (
          <>
            <div>
              <label className="block text-xs font-medium text-ink-secondary mb-2">
                Rust Application Target
              </label>
              <div className="grid gap-3 md:grid-cols-3">
                {rustTargets.map((t) => {
                  const active = rustTarget === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => handleSelectTarget(t.id)}
                      className={`text-left rounded-lg border p-3.5 transition cursor-pointer ${
                        active
                          ? 'border-moss bg-moss-soft'
                          : 'border-line bg-surface-subtle hover:border-line-strong'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-ink">{t.label}</span>
                        {t.supportsLivePreview && (
                          <span className="rounded border border-success-border bg-success-soft px-1.5 py-0.5 font-mono text-[10px] text-success">
                            Live Preview
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-[11px] text-ink-muted">{t.description}</p>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                  Rust Framework
                </label>
                <select
                  value={rustFramework}
                  onChange={(e) => setRustFramework(e.target.value as RustFrameworkId)}
                  className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink focus:border-moss focus:outline-none"
                >
                  {(currentTargetMeta?.frameworks || []).map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.label} — {f.description}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-secondary mb-1.5">
                  OData / Backend Data Mode
                </label>
                <select
                  value={odataMode}
                  onChange={(e) => setOdataMode(e.target.value as ODataMode)}
                  className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink focus:border-moss focus:outline-none"
                >
                  <option value="mock-and-proxy">
                    Typed Client + Mock Data Store (works immediately in Live Preview)
                  </option>
                  <option value="client-only">Typed OData/REST Client Only</option>
                </select>
              </div>
            </div>
          </>
        ) : (
          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1.5">Job Title</label>
            <input
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              placeholder="e.g., Add CSV export endpoint and tests"
              className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink placeholder:text-ink-faint focus:border-moss focus:outline-none"
            />
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-ink-secondary mb-1.5">
            {recipeId === 'sapui5-to-rust'
              ? 'Custom Conversion Notes (Optional)'
              : 'Task Description / Acceptance Criteria'}
          </label>
          <textarea
            rows={3}
            value={customInstructions}
            onChange={(e) => setCustomInstructions(e.target.value)}
            placeholder={
              recipeId === 'sapui5-to-rust'
                ? 'e.g., Prioritize exact master-detail split view parity and use SAP Horizon color palette...'
                : 'Describe what the software factory should build, fix, or refactor...'
            }
            className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink placeholder:text-ink-faint focus:border-moss focus:outline-none"
          />
        </div>

        {/* Vertex Models & Factory Brakes */}
        <datalist id="gemini-models-list">
          <option value="gemini-4-hydrogen" />
          <option value="gemini-4-neon" />
          <option value="gemini-4-argon" />
          <option value="gemini-4-carbon" />
          <option value="gemini-3-flash-preview" />
          <option value="gemini-3.1-pro-preview" />
        </datalist>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 pt-3 border-t border-line-subtle">
          <div>
            <label className="block text-[11px] font-medium text-ink-muted mb-1">Gemini Fast Model</label>
            <input
              list="gemini-models-list"
              value={modelFast}
              onChange={(e) => setModelFast(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface-subtle px-2.5 py-1.5 font-mono text-xs text-ink focus:border-moss focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-ink-muted mb-1">Gemini Pro Model</label>
            <input
              list="gemini-models-list"
              value={modelPro}
              onChange={(e) => setModelPro(e.target.value)}
              className="w-full rounded-lg border border-line bg-surface-subtle px-2.5 py-1.5 font-mono text-xs text-ink focus:border-moss focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-ink-muted mb-1">Plan Review Brake</label>
            <select
              value={planReview}
              onChange={(e) => setPlanReview(e.target.value as typeof planReview)}
              className="w-full rounded-lg border border-line bg-surface-subtle px-2.5 py-1.5 text-xs text-ink focus:border-moss focus:outline-none"
            >
              <option value="high-pain">High-pain / High-risk</option>
              <option value="always">Always ask human</option>
              <option value="never">Never pause on plan</option>
            </select>
          </div>
          <div className="flex flex-col justify-end gap-1.5 text-xs text-ink-secondary">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={specReview}
                onChange={(e) => setSpecReview(e.target.checked)}
                className="rounded border-line-strong accent-moss"
              />
              Run Spec Check (Grill)
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoMerge}
                onChange={(e) => setAutoMerge(e.target.checked)}
                className="rounded border-line-strong accent-moss"
              />
              Auto-merge low-risk passes
            </label>
          </div>
        </div>

        {/* Pre-launch Cost Estimate */}
        {(() => {
          const fastRate = pricing[modelFast] || { input: 1.5, output: 7.5, cacheRead: 0.075, blended: 2.4 };
          const proRate = pricing[modelPro] || { input: 3.0, output: 15.0, cacheRead: 0.15, blended: 4.8 };
          const cx = inventory?.complexity || 'medium';
          const scale =
            cx === 'low'
              ? { fast: [0.3, 0.7], pro: [0.8, 2.0] }
              : cx === 'high'
                ? { fast: [0.8, 1.8], pro: [3.5, 9.0] }
                : { fast: [0.5, 1.2], pro: [1.8, 5.0] };
          const lowUsd = (scale.fast[0] * fastRate.blended + scale.pro[0] * proRate.blended).toFixed(2);
          const highUsd = (scale.fast[1] * fastRate.blended + scale.pro[1] * proRate.blended).toFixed(2);
          return (
            <div className="rounded-lg border border-line bg-surface-subtle p-3.5 text-xs flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <div className="font-semibold text-ink">
                  Estimated Vertex AI Cost ({cx} complexity):{' '}
                  <span className="font-mono text-accent">~${lowUsd} – ${highUsd}</span> per full pipeline
                </div>
                <div className="text-[11px] text-ink-muted font-mono">
                  {modelFast}: ${fastRate.input}/1M in · ${fastRate.output}/1M out &nbsp;|&nbsp;{' '}
                  {modelPro}: ${proRate.input}/1M in · ${proRate.output}/1M out
                </div>
              </div>
              <span className="rounded-full border border-line bg-chip px-2.5 py-0.5 font-mono text-[11px] text-ink-secondary">
                Global endpoint · Live usage tracked per stage
              </span>
            </div>
          );
        })()}

        {launchErr && (
          <div className="rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-xs text-danger">
            {launchErr}
          </div>
        )}

        <div className="flex justify-end pt-2">
          <button
            type="button"
            disabled={!stagingId || launching}
            onClick={handleLaunch}
            className="inline-flex items-center gap-2 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-40 px-5 py-2.5 text-sm font-medium text-white transition cursor-pointer"
          >
            {launching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}
            Launch Factory Job
          </button>
        </div>
      </section>
    </div>
  );
}
