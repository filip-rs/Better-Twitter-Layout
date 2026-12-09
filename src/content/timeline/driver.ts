/**
 * Drives X's own (hidden) home timeline so that X's code does all network requests:
 * - "load more" = scroll the hidden window to the bottom; X fetches the next page.
 * - tabs = click X's native tab; X fetches that feed.
 * - refresh = scroll to top + click X's Home link; X fetches new posts.
 * Every response is captured by the MAIN-world hook and fed into the FeedStore.
 */
import type { CaptureMeta } from '../../shared/protocol';
import { count, log } from '../log';
import { SEL } from '../selectors';
import { parseTimeline } from './parse';
import type { FeedKey, FeedStore } from './store';

export interface Tab {
  label: string;
  key: FeedKey;
  selected: boolean;
}

export class TimelineDriver {
  activeFeed: FeedKey | null = null;
  tabs: Tab[] = [];
  private bindings = new Map<string, FeedKey>(); // tab label → feed key (learned)
  private pendingTabLabel: string | null = null;
  private loadRequestedAt = 0;
  private refreshingUntil = 0;
  private listeners = new Set<() => void>();
  lastError: string | null = null;

  constructor(
    private store: FeedStore,
    private opts: { atTop: () => boolean; freezeSeen: () => boolean },
  ) {}

  handleCapture(meta: CaptureMeta, body: string): void {
    count(`op:${meta.op}`);
    if (meta.op === 'TweetDetail') return;
    if (meta.status !== 200) {
      this.lastError = `${meta.op} HTTP ${meta.status}`;
      log('net', this.lastError);
      this.emit();
      return;
    }
    let json: unknown;
    try {
      json = JSON.parse(body);
    } catch {
      log('parse', `${meta.op}: invalid JSON`);
      return;
    }
    const parsed = parseTimeline(json);
    const key = this.feedKeyFor(meta);
    const cursor = typeof meta.variables?.cursor === 'string' ? meta.variables.cursor : undefined;
    const refreshing = Date.now() < this.refreshingUntil;
    const dir = this.store.ingest(key, parsed, cursor, {
      atTop: this.opts.atTop() || refreshing,
      freezeSeen: this.opts.freezeSeen(),
    });
    if (dir === 'prepend') this.refreshingUntil = 0;
    else this.loadRequestedAt = 0;
    if (!this.activeFeed) this.activeFeed = key;
    for (const e of parsed.errors) log('parse', e);
    log(
      'feed',
      `${meta.op} → ${key} ${dir}: +${parsed.items.length} items, ${parsed.skipped} skipped${
        parsed.alert ? `, alert(${parsed.alert.count ?? '?'})` : ''
      }`,
    );
    this.emit();
  }

  private feedKeyFor(meta: CaptureMeta): FeedKey {
    let key: FeedKey;
    if (meta.op === 'HomeTimeline') key = 'foryou';
    else if (meta.op === 'HomeLatestTimeline') key = 'following';
    else key = `list:${String(meta.variables?.listId ?? '?')}`;
    if (this.pendingTabLabel && !meta.variables?.cursor) {
      this.bindings.set(this.pendingTabLabel, key);
      this.pendingTabLabel = null;
      this.readTabs();
    }
    return key;
  }

  /** Mirrors X's native home tabs (For you / Following / pinned lists). */
  readTabs(): void {
    // Right after navigating to /home the previous page's tabs (e.g. a profile's) may still be in the DOM.
    if (location.pathname !== '/home') return;
    const els = [...document.querySelectorAll<HTMLElement>(SEL.homeTabs)];
    if (els.length === 0) return;
    const tabs = els.map((el, i): Tab => {
      const label = (el.textContent ?? '').trim() || `Tab ${i + 1}`;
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
    const els = [...document.querySelectorAll<HTMLElement>(SEL.homeTabs)];
    const el = els[index];
    if (!el) return;
    const tab = this.tabs[index];
    if (tab && !this.bindings.has(tab.label) && index >= 2) this.pendingTabLabel = tab.label;
    (el.querySelector('a') ?? el).click();
    if (tab) this.activeFeed = tab.key;
    this.emit();
    setTimeout(() => this.readTabs(), 300);
  }

  /** Asks X for the next page by scrolling its hidden timeline to the bottom. */
  loadMore(): void {
    const now = Date.now();
    if (now - this.loadRequestedAt < 4000) return;
    this.loadRequestedAt = now;
    const el = document.scrollingElement ?? document.documentElement;
    const bottom = el.scrollHeight;
    // Wiggle so X's scroll listener fires even if we are already at the bottom.
    window.scrollTo(0, Math.max(0, bottom - window.innerHeight * 2));
    requestAnimationFrame(() => window.scrollTo(0, el.scrollHeight));
    log('drive', `load more (native scroll → ${bottom})`);
  }

  /** Asks X to fetch new posts: back to the top, then "click Home" (X's refresh gesture). */
  refresh(): void {
    this.refreshingUntil = Date.now() + 15_000;
    window.scrollTo(0, 0);
    setTimeout(() => {
      document.querySelector<HTMLElement>(SEL.nav.home)?.click();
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
