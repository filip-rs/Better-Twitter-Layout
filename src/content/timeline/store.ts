/**
 * Per-feed state for the grid: segments of items, new-post batches, cursors, dedupe,
 * and the "posts you've already seen" bookkeeping.
 *
 * A feed is a list of segments (top first). The initial load and every "load more"
 * page go into the bottom segment. New posts arriving at the top wait in `pending`
 * until revealed (or are revealed right away if the user is at the top), and each
 * reveal becomes a new segment above the others. On reveal, every already-seen
 * item in the older segments is frozen into that segment's `seenKeys`, which the UI
 * collapses into a single "N posts you've already seen" bar.
 */
import type { FeedItem, ParsedTimeline } from './model';

export type FeedKey = string;
export type Direction = 'initial' | 'append' | 'prepend';

export interface Segment {
  id: number;
  items: FeedItem[];
  /** Items that were already seen when they entered, or when a newer batch was revealed. */
  seenKeys: Set<string>;
  /** User unfolded the "already seen" bar. */
  showSeen: boolean;
  /** Created by revealing new posts (vs. initial load). */
  isNew: boolean;
  createdAt: number;
}

export interface Feed {
  key: FeedKey;
  segments: Segment[];
  pending: FeedItem[];
  alert?: { count?: number; avatars: string[] };
  topCursor?: string;
  bottomCursor?: string;
  topCursors: Set<string>;
  bottomCursors: Set<string>;
  /** Main post ids already in this feed (segments + pending). */
  known: Set<string>;
  lastAppendAt: number;
  version: number;
}

export interface SeenLookup {
  allSeen(ids: string[]): boolean;
}

let segmentSeq = 1;

function newSegment(items: FeedItem[], isNew: boolean): Segment {
  return { id: segmentSeq++, items, seenKeys: new Set(), showSeen: false, isNew, createdAt: Date.now() };
}

export function mainId(item: FeedItem): string {
  return item.postIds[item.postIds.length - 1];
}

export class FeedStore {
  readonly feeds = new Map<FeedKey, Feed>();
  private listeners = new Set<() => void>();
  version = 0;
  /** What the last ingest added: new items, and how many of those weren't seen before. */
  lastAdded = { fresh: 0, unseen: 0 };

  constructor(private seen: SeenLookup) {}

  get(key: FeedKey): Feed {
    let f = this.feeds.get(key);
    if (!f) {
      f = {
        key,
        segments: [],
        pending: [],
        topCursors: new Set(),
        bottomCursors: new Set(),
        known: new Set(),
        lastAppendAt: 0,
        version: 0,
      };
      this.feeds.set(key, f);
    }
    return f;
  }

  itemCount(key: FeedKey): number {
    const f = this.feeds.get(key);
    return f ? f.segments.reduce((n, s) => n + s.items.length, 0) : 0;
  }

  classify(feed: Feed, requestCursor: string | undefined): Direction {
    const empty = feed.segments.length === 0 && feed.pending.length === 0;
    if (!requestCursor) return empty ? 'initial' : 'prepend';
    if (feed.bottomCursors.has(requestCursor)) return 'append';
    if (feed.topCursors.has(requestCursor)) return 'prepend';
    return empty ? 'initial' : 'append';
  }

  /**
   * Ingests one parsed response. `atTop` = the user is scrolled to the top of the grid,
   * in which case new posts are shown immediately instead of waiting behind the pill.
   */
  ingest(
    key: FeedKey,
    parsed: ParsedTimeline,
    requestCursor: string | undefined,
    opts: { atTop: boolean; freezeSeen: boolean },
  ): Direction {
    const feed = this.get(key);
    const dir = this.classify(feed, requestCursor);

    if (parsed.topCursor) feed.topCursors.add(parsed.topCursor);
    if (parsed.bottomCursor) feed.bottomCursors.add(parsed.bottomCursor);
    if (dir !== 'append' && parsed.topCursor) feed.topCursor = parsed.topCursor;
    if (dir !== 'prepend' && parsed.bottomCursor) feed.bottomCursor = parsed.bottomCursor;
    if (parsed.alert) feed.alert = parsed.alert;

    const fresh = parsed.items.filter((it) => {
      const id = mainId(it);
      if (feed.known.has(id)) return false;
      feed.known.add(id);
      return true;
    });
    this.lastAdded = { fresh: fresh.length, unseen: fresh.filter((it) => !this.seen.allSeen(it.postIds)).length };

    if (dir === 'prepend') {
      if (fresh.length) {
        feed.pending = [...fresh, ...feed.pending];
        if (opts.atTop) this.revealInto(feed, opts.freezeSeen);
      }
    } else {
      let seg = feed.segments[feed.segments.length - 1];
      if (!seg) {
        seg = newSegment([], false);
        feed.segments.push(seg);
      }
      for (const it of fresh) {
        seg.items.push(it);
        if (this.seen.allSeen(it.postIds)) seg.seenKeys.add(it.key);
      }
      feed.lastAppendAt = Date.now();
    }

    this.touch(feed);
    return dir;
  }

  /** Shows pending new posts as a new top segment; freezes what's been seen below. */
  reveal(key: FeedKey, freezeSeen: boolean): void {
    const feed = this.get(key);
    this.revealInto(feed, freezeSeen);
    this.touch(feed);
  }

  private revealInto(feed: Feed, freezeSeen: boolean) {
    feed.alert = undefined;
    if (feed.pending.length === 0) return;
    if (freezeSeen) {
      for (const seg of feed.segments) {
        for (const it of seg.items) if (this.seen.allSeen(it.postIds)) seg.seenKeys.add(it.key);
        seg.showSeen = false;
      }
    }
    const seg = newSegment(feed.pending, true);
    for (const it of seg.items) if (this.seen.allSeen(it.postIds)) seg.seenKeys.add(it.key);
    feed.segments.unshift(seg);
    feed.pending = [];
  }

  toggleShowSeen(key: FeedKey, segmentId: number): void {
    const feed = this.get(key);
    const seg = feed.segments.find((s) => s.id === segmentId);
    if (!seg) return;
    seg.showSeen = !seg.showSeen;
    this.touch(feed);
  }

  /** Applies an optimistic viewer-state change (like/repost/bookmark) to every copy of a post. */
  updatePost(postId: string, fn: (p: FeedItem['posts'][number]) => void): void {
    for (const feed of this.feeds.values()) {
      let hit = false;
      const visit = (items: FeedItem[]) => {
        for (const it of items) {
          for (const p of it.posts) {
            if (p.id === postId) {
              fn(p);
              hit = true;
            }
          }
        }
      };
      for (const s of feed.segments) visit(s.items);
      visit(feed.pending);
      if (hit) this.touch(feed);
    }
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private touch(feed: Feed) {
    feed.version++;
    this.version++;
    for (const fn of this.listeners) fn();
  }
}
