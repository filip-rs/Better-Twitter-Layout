import { describe, expect, it } from 'vitest';
import { columnCount, isExtension, place } from '../src/content/grid/masonry';

const H: Record<string, number> = { a: 100, b: 50, c: 50, d: 30, e: 200, f: 10 };
const h = (k: string) => H[k];

describe('masonry', () => {
  it('drops each item into the shortest column', () => {
    const p = place(null, ['a', 'b', 'c', 'd'], 3, h);
    expect(['a', 'b', 'c', 'd'].map((k) => p.col.get(k))).toEqual([0, 1, 2, 1]);
    expect(p.heights).toEqual([100, 80, 50]);
  });

  it('is sticky when items are appended', () => {
    const p1 = place(null, ['a', 'b', 'c'], 3, h);
    const p2 = place(p1, ['a', 'b', 'c', 'd', 'e'], 3, h);
    for (const k of ['a', 'b', 'c']) expect(p2.col.get(k)).toBe(p1.col.get(k));
    expect(p2.order).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('starts over when items disappear or the column count changes', () => {
    const p1 = place(null, ['a', 'b', 'c', 'd'], 3, h);
    const p2 = place(p1, ['a', 'c', 'd'], 3, h);
    expect(p2.order).toEqual(['a', 'c', 'd']);
    expect(p2.col.get('c')).toBe(1);
    const p3 = place(p1, ['a', 'b', 'c', 'd'], 2, h);
    expect(p3.cols).toBe(2);
    expect(p3.heights.length).toBe(2);
  });

  it('detects prefix extensions', () => {
    expect(isExtension(['a', 'b'], ['a', 'b', 'c'])).toBe(true);
    expect(isExtension(['a', 'b'], ['a', 'c'])).toBe(false);
    expect(isExtension(['a', 'b'], ['a'])).toBe(false);
  });

  it('computes column counts', () => {
    expect(columnCount(1680, 420, 3, 12)).toBe(3);
    expect(columnCount(1000, 420, 3, 12)).toBe(2);
    expect(columnCount(300, 420, 3, 12)).toBe(1);
    expect(columnCount(4000, 420, 3, 12)).toBe(3);
  });
});
