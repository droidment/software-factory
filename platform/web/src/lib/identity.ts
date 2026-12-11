import type { AuthorIdentity } from './types';

const STORAGE_KEY = 'sf_community_identity_v1';

export interface StoredIdentityState {
  identity: AuthorIdentity;
  configured: boolean;
}

function randomId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `user-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `user-${Math.random().toString(36).slice(2, 10)}`;
}

export function loadIdentity(): StoredIdentityState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<StoredIdentityState>;
      if (parsed?.identity?.id && parsed?.identity?.name) {
        return {
          identity: {
            id: parsed.identity.id,
            name: parsed.identity.name,
            role: parsed.identity.role || 'Domain Expert',
            kind: 'human',
          },
          configured: Boolean(parsed.configured),
        };
      }
    }
  } catch {
    // ignore storage failures
  }

  return {
    identity: {
      id: randomId(),
      name: 'Guest Expert',
      role: 'Solution Contributor',
      kind: 'human',
    },
    configured: false,
  };
}

export function saveIdentity(name: string, role: string): StoredIdentityState {
  const current = loadIdentity();
  const next: StoredIdentityState = {
    identity: {
      id: current.identity.id || randomId(),
      name: name.trim() || 'Expert',
      role: role.trim() || 'Solution Contributor',
      kind: 'human',
    },
    configured: true,
  };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage failures
  }
  return next;
}
