/**
 * The grid overlay for the Home feed: tabs, new-posts pill, and the feed's segments laid
 * out as masonry columns. Cards are measured off-screen first and then dropped into the
 * shortest column; once placed they never move (unless the column count changes).
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { columnCount, isExtension, place, type Placement } from '../grid/masonry';
import { log } from '../log';
import type { SeenMode } from '../settings';
import type { FeedItem } from '../timeline/model';
import type { Feed, Segment } from '../timeline/store';
import { Card } from './Card';
import { useSubscription, useUi } from './context';
import { relTime } from './format';
import { IconArrowUp, IconRefresh } from './icons';

const GAP = 12;
const PAD_X = 16;

/* ------------------------------------------------------------------ segment */

const placements = new WeakMap<Segment, Placement>();
/** Measured card heights at the current column width. */
const heights = new Map<string, number>();
let heightsWidth = 0;

function CardSlot({ item, dim, ro }: { item: FeedItem; dim: boolean; ro: ResizeObserver }) {
  const ui = useUi();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    ro.observe(el);
    const tracked = !ui.seen.allSeen(item.postIds);
    if (tracked) ui.tracker.observe(el, item.postIds);
    return () => {
      ro.unobserve(el);
      if (tracked) ui.tracker.unobserve(el);
    };
  }, [item.key]);
  return (
    <div ref={ref} data-key={item.key} style={{ marginBottom: `${GAP}px` }}>
      <Card item={item} dim={dim} />
    </div>
  );
}

function SegmentView({ feed, seg, cols, colWidth, mode, first }: { feed: Feed; seg: Segment; cols: number; colWidth: number; mode: SeenMode; first: boolean }) {
  const ui = useUi();
  const [, force] = useState(0);
  const measureRef = useRef<HTMLDivElement>(null);
  const roRef = useRef<ResizeObserver | null>(null);
  roRef.current ??= new ResizeObserver((entries) => {
    for (const e of entries) {
      const key = (e.target as HTMLElement).dataset.key;
      if (key) heights.set(key, (e.target as HTMLElement).offsetHeight);
    }
  });
  useEffect(() => () => roRef.current?.disconnect(), []);

  if (Math.abs(heightsWidth - colWidth) > 1) {
    heights.clear();
    heightsWidth = colWidth;
  }

  const hideSeen = mode === 'collapse' && !seg.showSeen;
  const visible = seg.items.filter((it) => !(hideSeen && seg.seenKeys.has(it.key)));
  const keys = visible.map((it) => it.key);
  const byKey = new Map(visible.map((it) => [it.key, it]));

  const prev = placements.get(seg) ?? null;
  const base = prev && prev.cols === cols && isExtension(prev.order, keys) ? prev : null;
  const toPlace = keys.slice(base ? base.order.length : 0);
  const unmeasured = toPlace.filter((k) => !heights.has(k));

  let current: Placement | null = base;
  if (toPlace.length && unmeasured.length === 0) {
    // Recompute column heights from real sizes (expanded threads, loaded media) before adding.
    const h = (k: string) => heights.get(k) ?? 0;
    let start: Placement | null = null;
    if (base) {
      start = { ...base, heights: new Array(cols).fill(0) };
      for (const k of base.order) start.heights[base.col.get(k) ?? 0] += h(k) + GAP;
    }
    current = place(start, keys, cols, h, GAP);
    placements.set(seg, current);
  } else if (!toPlace.length && base) {
    current = base;
  }

  useLayoutEffect(() => {
    const box = measureRef.current;
    if (!box || unmeasured.length === 0) return;
    for (const child of box.children) {
      const key = (child as HTMLElement).dataset.key;
      if (key) heights.set(key, (child as HTMLElement).offsetHeight);
    }
    force((x) => x + 1);
  });

  const columns: FeedItem[][] = Array.from({ length: cols }, () => []);
  if (current) {
    for (const k of current.order) {
      const it = byKey.get(k);
      if (it) columns[current.col.get(k) ?? 0].push(it);
    }
  } else if (prev && prev.cols === cols) {
    // Waiting for measurements of a re-layout: keep showing the old arrangement meanwhile.
    for (const k of prev.order) {
      const it = byKey.get(k);
      if (it) columns[prev.col.get(k) ?? 0].push(it);
    }
  }

  const seenCount = seg.items.reduce((n, it) => n + (seg.seenKeys.has(it.key) ? 1 : 0), 0);
  const dimKey = (k: string) => seg.seenKeys.has(k) && (mode === 'dim' || (mode === 'collapse' && seg.showSeen));

  return (
    <div class="segment" style={{ position: 'relative' }}>
      {seg.isNew && (
        <div class="seg-head">
          {seg.items.length} new post{seg.items.length === 1 ? '' : 's'} · {relTime(seg.createdAt)} ago
        </div>
      )}
      {!seg.isNew && !first && <div class="seg-head">Earlier</div>}
      {mode === 'collapse' && seenCount > 0 && (
        <button class="seenbar" onClick={() => ui.store.toggleShowSeen(feed.key, seg.id)}>
          {seg.showSeen ? `Hide the ${seenCount} posts you've already seen` : `${seenCount} post${seenCount === 1 ? '' : 's'} you've already seen · show`}
        </button>
      )}
      <div class="columns" style={{ gap: `${GAP}px` }}>
        {columns.map((list, c) => (
          <div class="col" key={c} style={{ width: `${colWidth}px` }}>
            {list.map((it) => (
              <CardSlot key={it.key} item={it} dim={dimKey(it.key)} ro={roRef.current!} />
            ))}
          </div>
        ))}
      </div>
      {unmeasured.length > 0 && (
        <div class="measure" ref={measureRef} style={{ width: `${colWidth}px` }} aria-hidden="true">
          {unmeasured.map((k) => {
            const it = byKey.get(k)!;
            return (
              <div key={k} data-key={k}>
                <Card item={it} dim={false} />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ overlay */

export function GridOverlay({ visible, scrollerRef }: { visible: boolean; scrollerRef: { current: HTMLDivElement | null } }) {
  const ui = useUi();
  useSubscription(ui.store.subscribe.bind(ui.store));
  useSubscription(ui.driver.subscribe.bind(ui.driver));
  const [width, setWidth] = useState(0);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const scrollPos = useRef(new Map<string, number>());
  const lastFeed = useRef<string | null>(null);
  const [waitedLong, setWaitedLong] = useState(false);

  const feedKey = ui.driver.activeFeed;
  const feed = feedKey ? ui.store.feeds.get(feedKey) : undefined;
  const s = ui.settings;

  // Track the available width.
  useEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    setWidth(el.clientWidth);
    ui.tracker.attach(el);
    return () => ro.disconnect();
  }, []);

  // Per-feed scroll position.
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el || feedKey === lastFeed.current) return;
    if (lastFeed.current) scrollPos.current.set(lastFeed.current, el.scrollTop);
    el.scrollTop = feedKey ? (scrollPos.current.get(feedKey) ?? 0) : 0;
    lastFeed.current = feedKey;
  }, [feedKey]);

  // Keep X's hidden timeline loading while our sentinel is near the viewport; mirror tabs.
  useEffect(() => {
    if (!visible) return;
    const t = setInterval(() => {
      ui.driver.readTabs();
      const el = scrollerRef.current;
      const sentinel = sentinelRef.current;
      if (!el || !sentinel) return;
      const gap = sentinel.getBoundingClientRect().top - el.getBoundingClientRect().bottom;
      if (gap < 1600) ui.driver.loadMore();
    }, 600);
    const w = setTimeout(() => setWaitedLong(true), 12_000);
    return () => {
      clearInterval(t);
      clearTimeout(w);
    };
  }, [visible]);

  const inner = Math.max(0, width - PAD_X * 2);
  const cols = columnCount(inner, s.minColumnWidth, s.maxColumns, GAP);
  const colWidth = Math.max(200, Math.min(s.maxColumnWidth, Math.floor((inner - GAP * (cols - 1)) / cols)));
  const gridWidth = cols * colWidth + GAP * (cols - 1);

  const pendingCount = feed?.pending.length ?? 0;
  const alertCount = feed?.alert?.count;
  const showPill = pendingCount > 0 || !!feed?.alert;
  const pillAvatars = pendingCount
    ? [...new Set(feed!.pending.map((it) => it.posts[it.posts.length - 1].author.avatar))].slice(0, 3)
    : (feed?.alert?.avatars ?? []);

  const revealNew = () => {
    if (!feedKey) return;
    if (pendingCount > 0) {
      ui.store.reveal(feedKey, s.seenMode !== 'off');
      log('feed', `revealed ${pendingCount} new posts`);
    } else {
      ui.driver.refresh();
    }
    scrollerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const hasItems = !!feed && feed.segments.some((sg) => sg.items.length > 0);

  return (
    <div class={`overlay ${visible ? '' : 'hidden'}`} ref={scrollerRef} tabIndex={-1}>
      <div class="topbar">
        {ui.driver.tabs.map((t, i) => (
          <button
            key={t.label}
            class={`tab ${t.key === feedKey ? 'active' : ''}`}
            onClick={() => {
              if (t.key === feedKey) scrollerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
              else ui.driver.selectTab(i);
            }}
          >
            {t.label}
          </button>
        ))}
        <div class="topbar-actions">
          <button class="icon-btn" title="Check for new posts" onClick={revealNew}>
            <IconRefresh size={18} />
          </button>
        </div>
      </div>

      {showPill && (
        <div class="pill">
          <button onClick={revealNew}>
            <IconArrowUp size={16} />
            {pillAvatars.length > 0 && (
              <span class="avatars">
                {pillAvatars.map((a) => (
                  <img key={a} src={a} alt="" />
                ))}
              </span>
            )}
            {pendingCount > 0 ? `${pendingCount} new post${pendingCount === 1 ? '' : 's'}` : `${alertCount ?? 'New'} posts`}
          </button>
        </div>
      )}

      <div class="feed" style={{ width: `${gridWidth}px` }}>
        {!hasItems && (
          <div class="empty">
            <b>
              <span class="spinner" /> Loading your timeline…
            </b>
            {waitedLong && (
              <div>
                Nothing captured from X yet. Try reloading the page. If it keeps happening, X may have changed its API: enable the debug panel in the
                extension options.
              </div>
            )}
          </div>
        )}
        {feed?.segments.map((seg, i) => (
          <SegmentView key={seg.id} feed={feed} seg={seg} cols={cols} colWidth={colWidth} mode={s.seenMode} first={i === 0} />
        ))}
        {hasItems && (
          <div class="sentinel" ref={sentinelRef}>
            <span class="spinner" />
          </div>
        )}
      </div>
    </div>
  );
}
