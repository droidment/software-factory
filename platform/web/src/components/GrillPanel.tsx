import { useState } from 'react';
import { Check, ChevronDown, ChevronRight, MessageSquareWarning, Send, Sparkles } from 'lucide-react';
import type { ParsedGrill } from '../lib/types';
import { MarkdownView } from './MarkdownView';

export function GrillPanel({
  grill,
  grillRaw,
  busy,
  onAcceptAll,
  onSubmitAnswers,
}: {
  grill: ParsedGrill | null;
  grillRaw: string | null;
  busy: boolean;
  onAcceptAll: () => void;
  onSubmitAnswers: (text: string) => void;
}) {
  const items = Array.isArray(grill?.items) ? grill.items : [];
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [showRaw, setShowRaw] = useState(items.length === 0);

  const submitCustom = () => {
    const lines = items.map((item, idx) => {
      const key = `${item.section}-${item.n}-${idx}`;
      const val =
        answers[key]?.trim() || item.recommendation || 'Accept recommendation';
      const label = item.section === 'question' ? `Q${item.n}` : `Gap ${item.n}`;
      return `${label}: ${val}`;
    });
    if (lines.length === 0) {
      onAcceptAll();
      return;
    }
    onSubmitAnswers(lines.join('\n'));
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <MessageSquareWarning className="h-5 w-5 text-accent" />
          <div>
            <h3 className="text-sm font-semibold text-ink">
              Spec Check Findings ({items.length} item{items.length === 1 ? '' : 's'})
            </h3>
            <p className="text-xs text-ink-muted">
              Review the spec check recommendations below, accept all, or provide custom decisions.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {grillRaw && (
            <button
              type="button"
              onClick={() => setShowRaw((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface hover:bg-surface-subtle px-3 py-1.5 text-xs text-ink-secondary cursor-pointer"
            >
              {showRaw ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
              {showRaw ? 'Hide Full Spec Check' : 'Show Full Spec Check'}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={onAcceptAll}
            className="inline-flex items-center gap-1.5 rounded-lg bg-moss hover:bg-moss-hover disabled:opacity-50 px-3.5 py-1.5 text-xs font-medium text-white transition cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Accept All Recommendations
          </button>
        </div>
      </div>

      {showRaw && grillRaw && (
        <div className="rounded-lg border border-line bg-surface p-4 max-h-80 overflow-y-auto">
          <MarkdownView content={grillRaw} />
        </div>
      )}

      {items.length > 0 && (
        <div className="space-y-3">
          {items.map((item, idx) => {
            const key = `${item.section}-${item.n}-${idx}`;
            const selected = answers[key] || '';
            const badge = item.section === 'question' ? `Question ${item.n}` : `Gap ${item.n}`;
            return (
              <div
                key={key}
                className="rounded-lg border border-line bg-surface p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-xs text-ink-secondary leading-relaxed">
                    <span className="inline-block rounded border border-line bg-chip px-1.5 py-0.5 font-mono text-[11px] text-ink mr-2">
                      {badge}
                    </span>
                    <span>{item.text}</span>
                  </div>
                  {item.needsHuman ? (
                    <span className="shrink-0 rounded-full bg-accent-soft border border-accent-border px-2 py-0.5 text-[11px] text-accent">
                      needs human{item.reason ? `: ${item.reason}` : ''}
                    </span>
                  ) : (
                    <span className="shrink-0 rounded-full bg-success-soft border border-success-border px-2 py-0.5 text-[11px] text-success inline-flex items-center gap-1">
                      <Check className="h-3 w-3" /> auto-answerable
                    </span>
                  )}
                </div>

                {item.recommendation && (
                  <p className="text-xs text-success bg-success-soft border border-success-border rounded-md px-3 py-2">
                    <span className="font-semibold">Recommended:</span> {item.recommendation}
                  </p>
                )}

                <input
                  type="text"
                  value={selected}
                  onChange={(e) => setAnswers((prev) => ({ ...prev, [key]: e.target.value }))}
                  placeholder="Optional custom decision (leave blank to use recommendation)..."
                  className="w-full rounded-md border border-line bg-surface-subtle px-3 py-1.5 text-xs text-ink placeholder:text-ink-faint focus:border-moss focus:outline-none"
                />
              </div>
            );
          })}
        </div>
      )}

      {items.length > 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            disabled={busy}
            onClick={submitCustom}
            className="inline-flex items-center gap-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 px-4 py-2 text-xs font-medium text-white transition cursor-pointer"
          >
            <Send className="h-3.5 w-3.5" />
            Submit Answers &amp; Resume
          </button>
        </div>
      )}
    </div>
  );
}
