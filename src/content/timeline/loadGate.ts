/**
 * Decides when the grid may ask X for another page of the timeline.
 *
 * X rate-limits timeline requests per account, so "the bottom of the grid is in view" is
 * not enough on its own: a page that adds nothing visible (duplicates, or posts already
 * seen and folded away) leaves the bottom in view, and asking again every second would
 * burn through the limit and lock X up for minutes. So:
 *  - at most `maxAutoLoads` pages in a row without the user scrolling further,
 *    and only one after pages that added nothing;
 *  - the wait between requests doubles after each page that added nothing;
 *  - errors (429 and friends) and a nearly used-up rate limit pause loading entirely.
 */

export interface GateConfig {
  minGapMs: number;
  maxGapMs: number;
  maxAutoLoads: number;
  /** Scrolling down this far counts as "the user wants more". */
  progressPx: number;
}

export const DEFAULT_GATE: GateConfig = { minGapMs: 2500, maxGapMs: 60_000, maxAutoLoads: 4, progressPx: 400 };

export class LoadGate {
  private lastRequest = -Infinity;
  private awaiting = false;
  private gapMs: number;
  private fruitless = 0;
  private autoLoads = 0;
  private scrollMark = 0;
  private context: string | null = null;
  pausedUntil = 0;
  pauseReason: string | null = null;

  constructor(private cfg: GateConfig = DEFAULT_GATE) {
    this.gapMs = cfg.minGapMs;
  }

  /** The bottom of the grid is near. True = ask X for the next page now. */
  tryLoad(now: number, scrollTop: number, context: string): boolean {
    if (context !== this.context) {
      // Another feed (own scroll position): start counting afresh.
      this.context = context;
      this.scrollMark = scrollTop;
      this.autoLoads = 0;
    }
    this.scrollMark = Math.min(this.scrollMark, scrollTop);
    if (scrollTop >= this.scrollMark + this.cfg.progressPx) {
      this.autoLoads = 0;
      this.scrollMark = scrollTop;
    }
    if (this.paused(now)) return false;
    if (this.awaiting && now - this.lastRequest >= this.gapMs) {
      // X never answered the last request (end of the feed, or it ignored the scroll).
      this.awaiting = false;
      this.noteFruitless();
    }
    if (now - this.lastRequest < this.gapMs) return false;
    if (this.autoLoads >= this.limit()) return false;
    this.lastRequest = now;
    this.awaiting = true;
    this.autoLoads++;
    return true;
  }

  /** Explicit "Load more" click. Still refused while X is rate-limiting us. */
  force(now: number): boolean {
    if (this.paused(now)) return false;
    this.autoLoads = 0;
    this.lastRequest = now;
    this.awaiting = true;
    this.autoLoads++;
    return true;
  }

  /** A page arrived; `added` = how many cards it made visible. */
  result(added: number): void {
    this.awaiting = false;
    if (added > 0) {
      this.fruitless = 0;
      this.gapMs = this.cfg.minGapMs;
    } else {
      this.noteFruitless();
    }
  }

  /** Stop asking until `until` (ms epoch). */
  pause(until: number, reason: string): void {
    this.awaiting = false;
    if (until > this.pausedUntil) {
      this.pausedUntil = until;
      this.pauseReason = reason;
    }
  }

  paused(now: number): boolean {
    return now < this.pausedUntil;
  }

  /** Bottom is in view but we're holding back until the user scrolls (or clicks "Load more"). */
  waitingForUser(now: number): boolean {
    return !this.paused(now) && this.autoLoads >= this.limit();
  }

  private limit(): number {
    return this.fruitless >= 2 ? 1 : this.cfg.maxAutoLoads;
  }

  private noteFruitless() {
    this.fruitless++;
    this.gapMs = Math.min(this.gapMs * 2, this.cfg.maxGapMs);
  }
}

/** How long to back off after X answered a timeline request with an error. */
export function pauseForStatus(status: number): number {
  if (status === 429) return 5 * 60_000;
  if (status === 401 || status === 403) return 2 * 60_000;
  return 30_000;
}
