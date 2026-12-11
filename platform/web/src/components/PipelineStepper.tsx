import { CheckCircle2, CircleDot, PauseCircle, XCircle } from 'lucide-react';
import { formatDurationMs } from '../lib/api';

const PIPELINE_STAGES = [
  { id: 'intake', label: 'Intake' },
  { id: 'design', label: 'Design' },
  { id: 'spec', label: 'Spec' },
  { id: 'grill', label: 'Grill' },
  { id: 'build', label: 'Build' },
  { id: 'gate', label: 'Gate' },
  { id: 'review', label: 'Review' },
  { id: 'approve', label: 'Approve' },
  { id: 'merged', label: 'Shipped' },
];

export function PipelineStepper({
  currentStage,
  history,
  durations,
  running,
}: {
  currentStage: string;
  history: Array<{ stage: string; at: string; note?: string }>;
  durations: Record<string, number>;
  running: boolean;
}) {
  const visited = new Set(history.map((h) => h.stage));

  return (
    <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
      {PIPELINE_STAGES.map((st, idx) => {
        const isCurrent = currentStage === st.id;
        const isDone =
          (visited.has(st.id) && !isCurrent && currentStage !== 'rejected') ||
          (st.id === 'merged' && currentStage === 'merged');
        const isRejected = currentStage === 'rejected' && isCurrent;
        const dur = durations[st.id];

        return (
          <div key={st.id} className="flex items-center gap-1.5 shrink-0">
            <div
              className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs font-medium transition ${
                isCurrent
                  ? running
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-warning-border bg-warning-soft text-warning'
                  : isDone
                    ? 'border-success-border bg-success-soft text-success'
                    : isRejected
                      ? 'border-danger-border bg-danger-soft text-danger'
                      : 'border-line bg-surface-subtle text-ink-faint'
              }`}
            >
              {isCurrent && running ? (
                <CircleDot className="h-3.5 w-3.5 animate-pulse text-accent" />
              ) : isCurrent ? (
                <PauseCircle className="h-3.5 w-3.5 text-warning" />
              ) : isDone ? (
                <CheckCircle2 className="h-3.5 w-3.5 text-success" />
              ) : isRejected ? (
                <XCircle className="h-3.5 w-3.5 text-danger" />
              ) : (
                <span className="h-2 w-2 rounded-full bg-line-strong" />
              )}
              <span>{st.label}</span>
              {dur ? (
                <span className="font-mono text-[10px] opacity-75">{formatDurationMs(dur)}</span>
              ) : null}
            </div>
            {idx < PIPELINE_STAGES.length - 1 && (
              <div className={`h-px w-3 ${isDone ? 'bg-success-border' : 'bg-line'}`} />
            )}
          </div>
        );
      })}
    </div>
  );
}
