import { describe, expect, it } from 'vitest';
import { parseTimeline } from '../src/content/timeline/parse';
import { FeedStore } from '../src/content/timeline/store';
import { page } from './fixtures/sample';

function setup() {
  const seen = new Set<string>();
  const store = new FeedStore({ allSeen: (ids) => ids.length > 0 && ids.every((id) => seen.has(id)) });
  const opts = { atTop: false, freezeSeen: true };
  return { seen, store, opts };
}

const keys = (items: { key: string }[]) => items.map((i) => i.key);

describe('FeedStore', () => {
  it('initial load, then bottom-cursor pages append and dedupe', () => {
    const { store, opts } = setup();
    expect(store.ingest('f', parseTimeline(page(['1', '2'], 'T1', 'B1')), undefined, opts)).toBe('initial');
    expect(store.ingest('f', parseTimeline(page(['2', '3'], 'T2', 'B2')), 'B1', opts)).toBe('append');
    const f = store.get('f');
    expect(f.segments).toHaveLength(1);
    expect(keys(f.segments[0].items)).toEqual(['p:1', 'p:2', 'p:3']);
    expect(f.bottomCursor).toBe('B2');
    expect(f.topCursor).toBe('T1');
  });

  it('new posts wait in pending, then reveal as a new top segment and collapse what was seen below', () => {
    const { seen, store, opts } = setup();
    store.ingest('f', parseTimeline(page(['1', '2', '3'], 'T1', 'B1')), undefined, opts);
    seen.add('1');
    seen.add('2'); // user scrolled past 1 and 2, not 3
    expect(store.ingest('f', parseTimeline(page(['9', '8', '1'], 'T2', 'B9')), 'T1', opts)).toBe('prepend');
    const f = store.get('f');
    expect(keys(f.pending)).toEqual(['p:9', 'p:8']); // 1 is a dupe
    expect(f.segments).toHaveLength(1);
    expect(f.topCursor).toBe('T2');
    expect(f.bottomCursor).toBe('B1'); // unchanged by a top page

    store.reveal('f', true);
    expect(f.pending).toEqual([]);
    expect(f.segments.map((s) => keys(s.items))).toEqual([
      ['p:9', 'p:8'],
      ['p:1', 'p:2', 'p:3'],
    ]);
    expect(f.segments[0].isNew).toBe(true);
    expect([...f.segments[1].seenKeys]).toEqual(['p:1', 'p:2']);
  });

  it('reveals immediately when the user is at the top', () => {
    const { store, opts } = setup();
    store.ingest('f', parseTimeline(page(['1'], 'T1', 'B1')), undefined, opts);
    store.ingest('f', parseTimeline(page(['5'], 'T2', 'B5')), undefined, { ...opts, atTop: true });
    const f = store.get('f');
    expect(f.pending).toEqual([]);
    expect(f.segments.map((s) => keys(s.items))).toEqual([['p:5'], ['p:1']]);
  });

  it('marks items already seen in earlier sessions on arrival', () => {
    const { seen, store, opts } = setup();
    seen.add('2');
    store.ingest('f', parseTimeline(page(['1', '2'], 'T1', 'B1')), undefined, opts);
    expect([...store.get('f').segments[0].seenKeys]).toEqual(['p:2']);
  });

  it('applies optimistic updates to every copy of a post', () => {
    const { store, opts } = setup();
    store.ingest('a', parseTimeline(page(['1'], 'T', 'B')), undefined, opts);
    store.ingest('b', parseTimeline(page(['1'], 'T', 'B')), undefined, opts);
    store.updatePost('1', (p) => (p.viewer.liked = true));
    expect(store.get('a').segments[0].items[0].posts[0].viewer.liked).toBe(true);
    expect(store.get('b').segments[0].items[0].posts[0].viewer.liked).toBe(true);
  });

  it('toggles the "already seen" bar per segment', () => {
    const { store, opts } = setup();
    store.ingest('f', parseTimeline(page(['1'], 'T', 'B')), undefined, opts);
    const seg = store.get('f').segments[0];
    store.toggleShowSeen('f', seg.id);
    expect(seg.showSeen).toBe(true);
  });
});
