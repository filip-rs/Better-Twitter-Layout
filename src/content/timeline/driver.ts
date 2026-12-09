/**
 * Drives X's own (hidden) home timeline so that X's code does all network requests:
 * - "load more" = scroll the hidden window to the bottom; X fetches the next page.
 * - tabs = click X's native tab; X fetches that feed.
 * - refresh = scroll to top + click X's Home link; X fetches new posts.
 * Every response is captured by the MAIN-world hook and fed into the FeedStore.
 * How often we ask for more is paced by a LoadGate (X rate-limits timeline requests).
 */
import type { CaptureMeta } from '../../shared/protocol';
import { count, log } from '../log';
import { SEL } from '../selectors';
import { LoadGate, pauseForStatus } from './loadGate';
import { parseTimeline } from './parse';
import type { FeedKey, FeedStore } from './store';

export interface Tab {
  label: string;
  key: FeedKey;
  selected: boolean;
}

/** Persists learned tab → feed bindings (pinned lists) across page loads. */
export interface BindingStore {
  load(): Promise<Record<string, string>>;
  save(bindings: Record<string, string>): void;
}

/** Below this many requests left in X's rate-limit window, stop loading until it resets. */
const RATE_RESERVE = 5;

/** X's home tabs; falls back to any tab strip in <main> if X moved them out of the primary column. */
function nativeTabs(): HTMLElement[] {
  const strict = [...document.querySelectorAll<HTMLElement>(SEL.homeTabs)];
  return strict.length ? strict : [...document.querySelectorAll<HTMLElement>(SEL.homeTabsLoose)];
}

/** X renders some tab labels twice (a hidden copy keeps the width stable): "For youFor you" → "For you". */
export function cleanTabLabel(raw: string): string {
  const text = raw.replace(/\s+/g, ' ').trim();
  const half = text.length / 2;
  return text.length > 0 && text.length % 2 === 0 && text.slice(0, half) === text.slice(half) ? text.slice(0, half) : text;
}

function tabLabel(el: Element, i: number): string {
  return cleanTabLabel(el.textContent ?? '') || `Tab ${i + 1}`;
}

export class TimelineDriver {
  activeFeed: FeedKey | null = null;
  tabs: Tab[] = [];
  readonly gate = new LoadGate();
  /** Timeline responses received (any status). */
  captures = 0;
  lastError: string | null = null;
  /** The last timeline response, kept for the debug report's field listing. */
  lastJson: unknown = null;
  private bindings = new Map<string, FeedKey>(); // tab label → feed key (learned)
  private refreshingUntil = 0;
  private statusKey = '';
  private listeners = new Set<() => void>();

  constructor(
    private store: FeedStore,
    private opts: { atTop: () => boolean; freezeSeen: () => boolean; bindings?: BindingStore },
  ) {}

  async loadBindings(): Promise<void> {
    try {
      const saved = (await this.opts.bindings?.load()) ?? {};
      for (const [label, key] of Object.entries(saved)) if (typeof key === 'string') this.bindings.set(cleanTabLabel(label), key);
    } catch {
      /* start without */
    }
  }

  handleCapture(meta: CaptureMeta, body: string): void {
    count(`op:${meta.op}`);
    if (meta.op === 'TweetDetail') return;
    this.captures++;
    const now = Date.now();

    if (meta.rate && meta.rate.remaining <= RATE_RESERVE) {
      const until = meta.rate.reset * 1000;
      if (until > now) {
        this.gate.pause(until, `X's rate limit is almost used up (${meta.rate.remaining} requests left)`);
        log('net', `${meta.op}: ${meta.rate.remaining} requests left, pausing until ${new Date(until).toLocaleTimeString()}`);
      }
    }

    if (meta.status !== 200) {
      this.lastError = meta.status === 429 ? 'X is rate-limiting timeline requests (HTTP 429)' : `${meta.op} failed (HTTP ${meta.status})`;
      const until = meta.rate && meta.rate.reset * 1000 > now ? meta.rate.reset * 1000 : now + pauseForStatus(meta.status);
      this.gate.pause(until, this.lastError);
      log('net', `${this.lastError}; loading paused until ${new Date(until).toLocaleTimeString()}`);
      this.emit();
      return;
    }

    let json: unknown;
    try {
      json = JSON.parse(body);
    } catch {
      this.lastError = `${meta.op}: X sent something that isn't JSON`;
      log('parse', this.lastError);
      this.emit();
      return;
    }
    this.lastJson = json;
    const parsed = parseTimeline(json);
    const key = this.feedKeyFor(meta);
    const cursor = typeof meta.variables?.cursor === 'string' ? meta.variables.cursor : undefined;

    if (parsed.items.length === 0 && parsed.errors.length && !parsed.topCursor && !parsed.bottomCursor) {
      // GraphQL-level error with HTTP 200 (e.g. "Rate limit exceeded").
      this.lastError = `${meta.op}: ${parsed.errors[0]}`;
      this.gate.pause(now + pauseForStatus(/rate limit/i.test(parsed.errors[0]) ? 429 : 500), this.lastError);
      log('net', this.lastError);
      this.emit();
      return;
    }
    this.lastError = null;

    const refreshing = now < this.refreshingUntil;
    const dir = this.store.ingest(key, parsed, cursor, {
      atTop: this.opts.atTop() || refreshing,
      freezeSeen: this.opts.freezeSeen(),
    });
    if (dir === 'prepend') this.refreshingUntil = 0;
    else this.gate.result(this.opts.freezeSeen() ? this.store.lastAdded.unseen : this.store.lastAdded.fresh);
    if (!this.activeFeed) this.activeFeed = key;
    for (const e of parsed.errors) log('parse', e);
    log(
      'feed',
      `${meta.op} → ${key} ${dir}: +${this.store.lastAdded.fresh} new (${this.store.lastAdded.unseen} unseen) of ${parsed.items.length}, ${parsed.skipped} skipped${
        parsed.alert ? `, alert(${parsed.alert.count ?? '?'})` : ''
      }${meta.rate ? `, ${meta.rate.remaining} requests left` : ''}`,
    );
    this.emit();
  }

  private feedKeyFor(meta: CaptureMeta): FeedKey {
    let key: FeedKey;
    if (meta.op === 'HomeTimeline') key = 'foryou';
    else if (meta.op === 'HomeLatestTimeline') key = 'following';
    else if (meta.op === 'CommunityTweetsTimeline') key = `community:${String(meta.variables?.communityId ?? '?')}`;
    else key = `list:${String(meta.variables?.listId ?? '?')}`;
    // A first page (no cursor) is what the selected tab shows: learn which feed a pinned tab is.
    if (!meta.variables?.cursor) this.learnSelectedTab(key);
    return key;
  }

  /**
   * Pinned tabs (lists, communities) can't be mapped by position, and X reopens the tab you
   * used last. Bind the selected tab's label to the feed that just loaded for it.
   */
  private learnSelectedTab(key: FeedKey): void {
    if (location.pathname !== '/home' || key.endsWith(':?')) return;
    const els = nativeTabs();
    const i = els.findIndex((el) => el.getAttribute('aria-selected') === 'true');
    if (i < 2) return; // For you / Following are mapped by position
    const label = tabLabel(els[i], i);
    const bound = this.bindings.get(label);
    if (bound === key) return;
    if (bound && this.store.itemCount(bound) > 0) return; // a working binding wins over a stray request
    this.bindings.set(label, key);
    this.opts.bindings?.save(Object.fromEntries(this.bindings));
    log('tabs', `tab "${label}" → ${key}`);
    this.readTabs();
  }

  /** Mirrors X's native home tabs (For you / Following / pinned lists). */
  readTabs(): void {
    // Right after navigating to /home the previous page's tabs (e.g. a profile's) may still be in the DOM.
    if (location.pathname !== '/home') return;
    const els = nativeTabs();
    if (els.length === 0) return;
    const tabs = els.map((el, i): Tab => {
      const label = tabLabel(el, i);
      const key = this.bindings.get(label) ?? (i === 0 ? 'foryou' : i === 1 ? 'following' : `tab:${label}`);
      return { label, key, selected: el.getAttribute('aria-selected') === 'true' };
    });
    const sel = tabs.find((t) => t.selected);
    const changed =
      tabs.length !== this.tabs.length ||
      tabs.some((t, i) => t.label !== this.tabs[i]?.label || t.selected !== this.tabs[i]?.selected || t.key !== this.tabs[i]?.key);
    this.tabs = tabs;
    if (sel && sel.key !== this.activeFeed) {
      this.activeFeed = sel.key;
      this.emit();
    } else if (changed) {
      this.emit();
    }
  }

  selectTab(index: number): void {
    const els = nativeTabs();
    const el = els[index];
    if (!el) return;
    const tab = this.tabs[index];
    (el.querySelector('a') ?? el).click();
    if (tab) this.activeFeed = tab.key;
    this.emit();
    setTimeout(() => this.readTabs(), 300);
  }

  /**
   * The bottom of the grid is near (`scrollTop` = the grid's scroll position).
   * Asks X for the next page by scrolling its hidden timeline, if the gate allows it.
   */
  loadMore(scrollTop: number, force = false): void {
    if (document.hidden) return;
    const now = Date.now();
    const ok = force ? this.gate.force(now) : this.gate.tryLoad(now, scrollTop, this.activeFeed ?? '');
    this.tick();
    if (!ok) return;
    const el = document.scrollingElement ?? document.documentElement;
    const bottom = el.scrollHeight;
    // Wiggle so X's scroll listener fires even if we are already at the bottom.
    window.scrollTo(0, Math.max(0, bottom - window.innerHeight * 2));
    requestAnimationFrame(() => window.scrollTo(0, el.scrollHeight));
    log('drive', `load more${force ? ' (button)' : ''} (native scroll → ${bottom})`);
  }

  /** Re-evaluates time-based status (pause expiry, waiting) and notifies the UI if it changed. */
  tick(): void {
    const now = Date.now();
    const key = `${this.gate.paused(now)}|${this.gate.waitingForUser(now)}`;
    if (key !== this.statusKey) {
      this.statusKey = key;
      this.emit();
    }
  }

  /** Asks X to fetch new posts: back to the top, then "click Home" (X's refresh gesture). */
  refresh(): void {
    this.refreshingUntil = Date.now() + 15_000;
    window.scrollTo(0, 0);
    setTimeout(() => {
      (document.querySelector<HTMLElement>(SEL.nav.home) ?? document.querySelector<HTMLElement>(SEL.nav.homeAny))?.click();
      log('drive', 'refresh (native Home click)');
    }, 250);
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
  }
}
