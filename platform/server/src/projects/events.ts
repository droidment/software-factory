import type { Response } from 'express';

export interface ProjectSseEvent {
  type:
    | 'project:updated'
    | 'message:added'
    | 'ai:thinking'
    | 'ai:error'
    | 'proposal:updated'
    | 'section:updated'
    | 'decision:updated'
    | 'job:launched';
  projectId: string;
  at: string;
  payload?: unknown;
}

export class ProjectEventHub {
  private subscribers = new Map<string, Set<Response>>();

  subscribeProject(projectId: string, res: Response): () => void {
    if (!this.subscribers.has(projectId)) {
      this.subscribers.set(projectId, new Set());
    }
    this.subscribers.get(projectId)!.add(res);
    return () => {
      this.subscribers.get(projectId)?.delete(res);
    };
  }

  broadcast(projectId: string, event: Omit<ProjectSseEvent, 'projectId' | 'at'>): void {
    const subs = this.subscribers.get(projectId);
    if (!subs || subs.size === 0) return;

    const full: ProjectSseEvent = {
      ...event,
      projectId,
      at: new Date().toISOString(),
    };
    const frame = `event: ${full.type}\ndata: ${JSON.stringify(full)}\n\n`;
    for (const res of subs) {
      try {
        res.write(frame);
      } catch {
        subs.delete(res);
      }
    }
  }
}
