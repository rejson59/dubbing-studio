import type { DubbingProject } from '../types/dubbing';

export type RoomSyncStatus = 'idle' | 'syncing' | 'synced' | 'error';

export interface RoomSyncSaveResult {
  ok: boolean;
  version?: number;
  conflict?: boolean;
  unauthorized?: boolean;
  project?: DubbingProject;
  error?: string;
}

export interface RoomSyncDeps {
  /** Save with optimistic locking. Version 0 means "create": the server refuses if a copy already exists. */
  save: (project: DubbingProject, expectedVersion: number) => Promise<RoomSyncSaveResult>;
  /** Current cloud copy; `project` undefined means "not in the room yet". Must reject on network errors. */
  load: (projectId: string) => Promise<{ project?: DubbingProject; version?: number }>;
  merge: (local: DubbingProject, remote: DubbingProject) => DubbingProject;
  /** Called when the cloud held changes we did not have. */
  onRemote: (remote: DubbingProject) => void;
  onStatus?: (status: RoomSyncStatus, error?: string) => void;
  onPendingChange?: (projectIds: string[]) => void;
  delayMs?: number;
  retryMs?: number;
  maxRetryMs?: number;
}

/**
 * Per-project outbox. An edit stays here until the server confirms it: a remote update,
 * a version conflict or a lost connection can delay a save but can never drop it.
 */
export class RoomSyncQueue {
  private pending = new Map<string, DubbingProject>();
  private versions = new Map<string, number>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<void> | null = null;
  private failures = 0;
  private stopped = false;
  private readonly deps: RoomSyncDeps;

  constructor(deps: RoomSyncDeps) {
    this.deps = deps;
  }

  hasPending(projectId?: string): boolean {
    return projectId ? this.pending.has(projectId) : this.pending.size > 0;
  }

  setVersion(projectId: string, version: number | undefined): void {
    if (version) this.versions.set(projectId, version);
  }

  /** Drop a deleted project together with its unsent edits. */
  forget(projectId: string): void {
    this.versions.delete(projectId);
    if (this.pending.delete(projectId)) this.notifyPending();
  }

  enqueue(project: DubbingProject): void {
    if (this.stopped) return;
    const isNew = !this.pending.has(project.id);
    this.pending.set(project.id, project);
    if (isNew) this.notifyPending();
    this.deps.onStatus?.('syncing');
    this.schedule(this.failures > 0 ? this.retryDelay() : (this.deps.delayMs ?? 600));
  }

  /** Try right now, e.g. when the browser is back online. */
  async flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.running) await this.running;
    if (this.stopped || this.pending.size === 0) return;
    this.running = this.run().finally(() => {
      this.running = null;
    });
    await this.running;
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private notifyPending(): void {
    this.deps.onPendingChange?.(Array.from(this.pending.keys()));
  }

  private retryDelay(): number {
    return Math.min(this.deps.maxRetryMs ?? 30_000, (this.deps.retryMs ?? 1500) * 2 ** Math.max(0, this.failures - 1));
  }

  private schedule(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), ms);
  }

  private async run(): Promise<void> {
    for (const id of Array.from(this.pending.keys())) {
      const failure = await this.saveOne(id);
      if (this.stopped) return;
      if (failure) {
        this.failures += 1;
        this.deps.onStatus?.('error', failure);
        this.schedule(this.retryDelay());
        return;
      }
    }
    this.failures = 0;
    if (this.pending.size > 0) this.schedule(this.deps.delayMs ?? 600);
    else this.deps.onStatus?.('synced');
  }

  /** Returns an error message, or null when saved. */
  private async saveOne(id: string): Promise<string | null> {
    try {
      if (!this.versions.has(id)) {
        const cloud = await this.deps.load(id);
        if (this.stopped) return null;
        if (cloud.project) this.absorb(id, cloud.project, cloud.version);
      }
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const project = this.pending.get(id);
        if (!project) return null;
        const res = await this.deps.save(project, this.versions.get(id) ?? 0);
        if (this.stopped) return null;
        if (res.ok) {
          this.setVersion(id, res.version);
          // A newer edit may have arrived while we were saving; then it stays pending.
          if (this.pending.get(id) === project) {
            this.pending.delete(id);
            this.notifyPending();
          }
          return null;
        }
        if (res.unauthorized) {
          this.stop();
          this.deps.onStatus?.('error', res.error);
          return null;
        }
        if (!res.conflict) return res.error || 'Nie udało się zapisać w pokoju.';
        if (res.project) this.absorb(id, res.project, res.version);
        else {
          const cloud = await this.deps.load(id);
          if (cloud.project) this.absorb(id, cloud.project, cloud.version);
          // Deleted from the room in the meantime: create it again.
          else this.versions.delete(id);
        }
      }
      return 'Zbyt wiele równoczesnych zmian — ponawiam zapis.';
    } catch (e) {
      return e instanceof Error ? e.message : 'Brak połączenia z pokojem.';
    }
  }

  private absorb(id: string, remote: DubbingProject, version?: number): void {
    this.setVersion(id, version);
    const mine = this.pending.get(id);
    if (mine) this.pending.set(id, this.deps.merge(mine, remote));
    this.deps.onRemote(remote);
  }
}
