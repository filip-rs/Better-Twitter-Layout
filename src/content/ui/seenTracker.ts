/**
 * Marks a card as seen once it has been at least half visible (or filled a good part
 * of the viewport, for tall cards) for SEEN_DWELL_MS while the grid is on screen.
 */
import type { SeenStore } from '../seen/seenStore';

const SEEN_DWELL_MS = 600;

export class SeenTracker {
  private io: IntersectionObserver | null = null;
  private ids = new WeakMap<Element, string[]>();
  private visibleSince = new Map<Element, number>();
  private timer: ReturnType<typeof setInterval> | null = null;
  active = false;

  constructor(private seen: SeenStore) {}

  attach(root: HTMLElement): void {
    this.io?.disconnect();
    this.io = new IntersectionObserver((entries) => this.onEntries(entries), {
      root,
      threshold: [0, 0.25, 0.5, 0.75, 1],
    });
    this.timer ??= setInterval(() => this.flush(), 250);
  }

  observe(el: Element, postIds: string[]): void {
    this.ids.set(el, postIds);
    this.io?.observe(el);
  }

  unobserve(el: Element): void {
    this.io?.unobserve(el);
    this.visibleSince.delete(el);
  }

  private onEntries(entries: IntersectionObserverEntry[]) {
    for (const e of entries) {
      const rootH = e.rootBounds?.height ?? window.innerHeight;
      const enough = e.intersectionRatio >= 0.5 || e.intersectionRect.height >= rootH * 0.4;
      if (enough) {
        if (!this.visibleSince.has(e.target)) this.visibleSince.set(e.target, Date.now());
      } else {
        this.visibleSince.delete(e.target);
      }
    }
  }

  private flush() {
    if (!this.active || document.visibilityState !== 'visible') {
      // Restart dwell timers once visible again.
      for (const el of this.visibleSince.keys()) this.visibleSince.set(el, Date.now());
      return;
    }
    const now = Date.now();
    for (const [el, since] of this.visibleSince) {
      if (now - since < SEEN_DWELL_MS) continue;
      const ids = this.ids.get(el);
      if (ids) this.seen.mark(ids);
      this.visibleSince.delete(el);
      this.io?.unobserve(el);
    }
  }
}
