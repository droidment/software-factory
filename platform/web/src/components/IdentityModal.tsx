import { useState } from 'react';
import { UserCheck, X } from 'lucide-react';
import type { AuthorIdentity } from '../lib/types';

const ROLE_PRESETS = [
  'SAP S/4HANA PM Lead',
  'MRO Reliability Engineer',
  'ABAP RAP Architect',
  'SAPUI5 / Fiori UX Specialist',
  'Rust Systems Engineer',
  'Flutter / Mobile Lead',
  'Product Owner',
];

export function IdentityModal(props: {
  initial: AuthorIdentity;
  onSave: (name: string, role: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(
    props.initial.name === 'Guest Expert' ? '' : props.initial.name,
  );
  const [role, setRole] = useState(
    props.initial.role === 'Solution Contributor' ? 'SAP S/4HANA PM Lead' : props.initial.role,
  );

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    props.onSave(name.trim(), role.trim() || 'Domain Expert');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
      <div className="w-full max-w-md rounded-lg border border-line bg-surface overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-line bg-surface-subtle">
          <div className="flex items-center gap-2">
            <UserCheck className="h-4 w-4 text-accent" />
            <h2 className="text-sm font-semibold text-ink">Your Community Identity</h2>
          </div>
          <button
            type="button"
            onClick={props.onClose}
            className="rounded-md p-1 text-ink-muted hover:bg-chip hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-xs text-ink-muted">
            Set the display name and expertise badge teammates and Gemini AI will see alongside your
            spec edits, votes, and messages.
          </p>

          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1.5">Display Name</label>
            <input
              type="text"
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Raj, Elena, Marcus"
              className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-moss focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-ink-secondary mb-1.5">Expertise Role</label>
            <input
              type="text"
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="e.g., SAP S/4HANA PM Lead"
              className="w-full rounded-lg border border-line bg-surface-subtle px-3 py-2 text-sm text-ink placeholder:text-ink-faint focus:border-moss focus:outline-none"
            />
            <div className="mt-2 flex flex-wrap gap-1.5">
              {ROLE_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRole(preset)}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] border transition cursor-pointer ${
                    role === preset
                      ? 'border-moss bg-moss-soft text-ink font-medium'
                      : 'border-line bg-surface-subtle text-ink-muted hover:text-ink'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={props.onClose}
              className="rounded-lg border border-line bg-surface px-3.5 py-2 text-xs font-medium text-ink-secondary hover:bg-surface-subtle cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!name.trim()}
              className="rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 px-4 py-2 text-xs font-medium text-white transition cursor-pointer"
            >
              Save Identity
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
