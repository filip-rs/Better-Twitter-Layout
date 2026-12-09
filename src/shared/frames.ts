/** postMessage protocol between our top-level content script and our x.com iframes. */

export const THREAD_PREFIX = 'neo-thread';
export const WORKER_NAME = 'neo-worker';

/** Sandbox for our x.com iframes: same-origin app, but no top-navigation (no frame-busting). */
export const FRAME_SANDBOX = [
  'allow-scripts',
  'allow-same-origin',
  'allow-forms',
  'allow-popups',
  'allow-popups-to-escape-sandbox',
  'allow-modals',
  'allow-downloads',
].join(' ');

export type FrameMsg =
  | { neo: 'thread-height'; frame: string; h: number }
  | { neo: 'thread-ready'; frame: string }
  | { neo: 'thread-navigate'; frame: string; path: string }
  | { neo: 'worker-ready' }
  | { neo: 'worker-action'; reqId: number; kind: ActionKind; id: string; value: boolean }
  | { neo: 'worker-result'; reqId: number; ok: boolean; error?: string };

export type ActionKind = 'like' | 'retweet' | 'bookmark';

const PREFIX = 'neo-msg:';

/** Messages travel as strings (simplest across Firefox's content-script/page boundary). */
export function encodeMsg(msg: FrameMsg): string {
  return PREFIX + JSON.stringify(msg);
}

export function decodeMsg(data: unknown): FrameMsg | null {
  if (typeof data !== 'string' || !data.startsWith(PREFIX)) return null;
  try {
    return JSON.parse(data.slice(PREFIX.length)) as FrameMsg;
  } catch {
    return null;
  }
}

export function waitFor<T>(fn: () => T | null | undefined | false, timeoutMs: number, everyMs = 100): Promise<T> {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      let v: T | null | undefined | false = null;
      try {
        v = fn();
      } catch {
        v = null;
      }
      if (v) return resolve(v);
      if (Date.now() - start > timeoutMs) return reject(new Error('timeout'));
      setTimeout(tick, everyMs);
    };
    tick();
  });
}
