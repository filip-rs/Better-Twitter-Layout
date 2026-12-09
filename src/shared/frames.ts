/** Our x.com iframes (inline threads, the action worker) and a polling helper. */

export const THREAD_PREFIX = 'neo-thread';
export const WORKER_NAME = 'neo-worker';
/** Set on our iframe elements ("thread" / "worker"); unlike window.name, the page inside can't change it. */
export const FRAME_ATTR = 'data-neo-frame';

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

export type ActionKind = 'like' | 'retweet' | 'bookmark';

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
