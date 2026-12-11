import { useEffect, useState } from 'react';
import { Award, BookOpen, CheckCircle2, Cpu, Plus, ShieldCheck, XCircle } from 'lucide-react';
import { api } from '../lib/api';
import type { HealthResponse } from '../lib/types';

export function GovernancePage({ health }: { health: HealthResponse | null }) {
  const [lessons, setLessons] = useState<
    Array<{ id: string; text: string; seen: number; agents: string[] }>
  >([]);
  const [scorecard, setScorecard] = useState<{
    detection?: { detected: number; planted: number; rate: number };
    falsePositives?: { fired: number; clean: number; rate: number };
    byClass?: Record<
      string,
      { detected: number; planted: number; fired: number; clean: number }
    >;
  } | null>(null);
  const [lessonText, setLessonText] = useState('');
  const [lessonAgent, setLessonAgent] = useState('builder');
  const [saving, setSaving] = useState(false);

  const load = () => {
    api
      .getGovernance()
      .then((res) => {
        setLessons(res.lessons);
        setScorecard(res.scorecard);
      })
      .catch(() => {});
  };

  useEffect(() => {
    load();
  }, []);

  const handleAddLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lessonText.trim()) return;
    setSaving(true);
    try {
      await api.addLesson(lessonText.trim(), [lessonAgent]);
      setLessonText('');
      load();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Governance, Memory &amp; Runtime</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Factory lessons memory, seeded-defect benchmark scorecard, and container Rust/Vertex toolchain diagnostics.
        </p>
      </div>

      {/* Container & Vertex Diagnostics */}
      <section className="rounded-lg border border-line bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
            <Cpu className="h-4 w-4 text-accent" /> Container Rust Toolchain &amp; Vertex AI Status
          </h2>
          <span className="font-mono text-xs text-ink-muted">
            Vertex AI: {health?.vertex.projectId || 'Not configured'} ({health?.vertex.location || 'global'})
          </span>
        </div>
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
          {Object.entries(health?.tools || {}).map(([name, info]) => (
            <div
              key={name}
              className="rounded-md border border-line bg-surface-subtle p-3 text-xs"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono font-semibold text-ink">{name}</span>
                {info.installed ? (
                  <CheckCircle2 className="h-4 w-4 text-success" />
                ) : (
                  <XCircle className="h-4 w-4 text-ink-faint" />
                )}
              </div>
              <div className="mt-1 truncate font-mono text-[11px] text-ink-muted" title={info.version || ''}>
                {info.version || 'Not installed on host'}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Benchmark Scorecard */}
      {scorecard?.detection && (
        <section className="rounded-lg border border-line bg-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-success" /> Deterministic Gate Benchmark (<code className="font-mono text-xs">bench/scorecard.json</code>)
            </h2>
            <div className="flex items-center gap-3 text-xs font-mono">
              <span className="text-success font-medium">
                Detected: {scorecard.detection.detected}/{scorecard.detection.planted}
              </span>
              {scorecard.falsePositives && (
                <span className="text-accent font-medium">
                  False Positives: {scorecard.falsePositives.fired}/{scorecard.falsePositives.clean}
                </span>
              )}
            </div>
          </div>
          {scorecard.byClass && (
            <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {Object.entries(scorecard.byClass).map(([cls, c]) => (
                <div
                  key={cls}
                  className="rounded-md border border-line bg-surface-subtle px-3 py-2 text-xs flex items-center justify-between"
                >
                  <span className="font-mono text-ink-secondary">{cls}</span>
                  <span className="font-mono font-medium text-success">
                    {c.detected}/{c.planted}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Lessons Memory */}
      <section className="rounded-lg border border-line bg-surface p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
            <BookOpen className="h-4 w-4 text-accent" /> Factory Lessons Memory ({lessons.length})
          </h2>
        </div>

        <form onSubmit={handleAddLesson} className="flex flex-col sm:flex-row gap-2">
          <select
            value={lessonAgent}
            onChange={(e) => setLessonAgent(e.target.value)}
            className="rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink focus:border-moss focus:outline-none"
          >
            <option value="all">all stages</option>
            <option value="builder">builder</option>
            <option value="spec">spec</option>
            <option value="reviewers">reviewers</option>
            <option value="intake">intake</option>
          </select>
          <input
            value={lessonText}
            onChange={(e) => setLessonText(e.target.value)}
            placeholder="Teach the factory a persistent lesson (stored via job.mjs lesson add)..."
            className="flex-1 rounded-lg border border-line bg-surface-subtle px-3 py-2 text-xs text-ink placeholder:text-ink-faint focus:border-moss focus:outline-none"
          />
          <button
            type="submit"
            disabled={saving || !lessonText.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 px-4 py-2 text-xs font-medium text-white cursor-pointer transition"
          >
            <Plus className="h-3.5 w-3.5" /> Add Lesson
          </button>
        </form>

        <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
          {lessons.map((l) => (
            <div
              key={l.id}
              className="rounded-md border border-line bg-surface-subtle p-3 text-xs space-y-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-semibold text-accent">{l.id}</span>
                  {l.agents.map((a) => (
                    <span key={a} className="rounded border border-line bg-chip px-1.5 py-0.5 font-mono text-[10px] text-ink-secondary">
                      {a}
                    </span>
                  ))}
                </div>
                <span
                  className={`inline-flex items-center gap-1 font-mono text-[11px] ${
                    l.seen >= 3 ? 'text-accent font-medium' : 'text-ink-muted'
                  }`}
                >
                  {l.seen >= 3 && <Award className="h-3.5 w-3.5" />}
                  seen {l.seen}x
                </span>
              </div>
              <p className="text-ink-secondary leading-relaxed">{l.text}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
