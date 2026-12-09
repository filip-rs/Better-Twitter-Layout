/** Tiny ring-buffer log for the debug panel (and the console). */

export interface LogEntry {
  at: number;
  kind: string;
  msg: string;
}

const MAX = 200;
const entries: LogEntry[] = [];
const listeners = new Set<() => void>();
export const counters: Record<string, number> = {};

export function log(kind: string, msg: string): void {
  entries.push({ at: Date.now(), kind, msg });
  if (entries.length > MAX) entries.shift();
  console.debug(`[neo:${kind}] ${msg}`);
  for (const fn of listeners) fn();
}

export function count(name: string, by = 1): void {
  counters[name] = (counters[name] ?? 0) + by;
}

export function recentLog(): readonly LogEntry[] {
  return entries;
}

export function onLog(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
