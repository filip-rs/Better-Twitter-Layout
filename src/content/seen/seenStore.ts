/**
 * Which posts the user has already seen. Kept in memory and (optionally) persisted
 * to storage.local in per-day shards ("seen:YYYYMMDD" → id[]) so writes stay small.
 */

export const SEEN_RETENTION_DAYS = 14;
export const SEEN_MAX_IDS = 30_000;

export interface KV {
  get(keys: null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

export function dayKey(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `seen:${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

/** Given all shard keys, the ones to delete: too old, or beyond the id budget (oldest first). */
export function shardsToPrune(
  shards: Record<string, string[]>,
  now: number,
  retentionDays = SEEN_RETENTION_DAYS,
  maxIds = SEEN_MAX_IDS,
): string[] {
  const cutoff = dayKey(now - retentionDays * 86_400_000);
  const keys = Object.keys(shards).sort().reverse(); // newest first
  const drop: string[] = [];
  let total = 0;
  for (const k of keys) {
    if (k < cutoff) {
      drop.push(k);
      continue;
    }
    total += shards[k].length;
    if (total > maxIds && k !== dayKey(now)) drop.push(k);
  }
  return drop;
}

export class SeenStore {
  private ids = new Set<string>();
  private today = new Set<string>();
  private todayKey = dayKey(Date.now());
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();

  constructor(
    private kv: KV | null,
    private persist: () => boolean,
  ) {}

  async load(): Promise<void> {
    if (!this.kv) return;
    const all = await this.kv.get(null);
    const shards: Record<string, string[]> = {};
    for (const [k, v] of Object.entries(all)) {
      if (k.startsWith('seen:') && Array.isArray(v)) shards[k] = v as string[];
    }
    const drop = new Set(shardsToPrune(shards, Date.now()));
    if (drop.size) await this.kv.remove([...drop]);
    for (const [k, ids] of Object.entries(shards)) {
      if (drop.has(k)) continue;
      for (const id of ids) this.ids.add(id);
      if (k === this.todayKey) for (const id of ids) this.today.add(id);
    }
    this.emit();
  }

  has(id: string): boolean {
    return this.ids.has(id);
  }

  allSeen(ids: string[]): boolean {
    return ids.length > 0 && ids.every((id) => this.ids.has(id));
  }

  get size(): number {
    return this.ids.size;
  }

  mark(ids: string[]): void {
    let changed = false;
    for (const id of ids) {
      if (this.ids.has(id)) continue;
      this.ids.add(id);
      changed = true;
      const key = dayKey(Date.now());
      if (key !== this.todayKey) {
        this.todayKey = key;
        this.today = new Set();
      }
      this.today.add(id);
    }
    if (!changed) return;
    this.emit();
    this.scheduleFlush();
  }

  async clear(): Promise<void> {
    this.ids.clear();
    this.today.clear();
    if (this.kv) {
      const all = await this.kv.get(null);
      await this.kv.remove(Object.keys(all).filter((k) => k.startsWith('seen:')));
    }
    this.emit();
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }

  private scheduleFlush() {
    if (!this.kv || !this.persist() || this.flushTimer) return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, 2000);
  }

  async flush(): Promise<void> {
    if (!this.kv || !this.persist()) return;
    await this.kv.set({ [this.todayKey]: [...this.today] });
  }
}
