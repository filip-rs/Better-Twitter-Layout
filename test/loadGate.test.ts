import { describe, expect, it } from 'vitest';
import { LoadGate, pauseForStatus } from '../src/content/timeline/loadGate';
import { readRate } from '../src/shared/protocol';

const cfg = { minGapMs: 1000, maxGapMs: 8000, maxAutoLoads: 3, progressPx: 400 };

describe('LoadGate', () => {
  it('spaces requests by the minimum gap', () => {
    const g = new LoadGate(cfg);
    expect(g.tryLoad(0, 0, 'f')).toBe(true);
    g.result(10);
    expect(g.tryLoad(500, 0, 'f')).toBe(false);
    expect(g.tryLoad(1000, 0, 'f')).toBe(true);
  });

  it('stops after a few pages without the user scrolling, resumes when they scroll', () => {
    const g = new LoadGate(cfg);
    let t = 0;
    for (let i = 0; i < 3; i++) {
      expect(g.tryLoad(t, 0, 'f')).toBe(true);
      g.result(5);
      t += 1000;
    }
    expect(g.tryLoad(t, 0, 'f')).toBe(false);
    expect(g.waitingForUser(t)).toBe(true);
    expect(g.tryLoad(t, 399, 'f')).toBe(false);
    expect(g.tryLoad(t, 400, 'f')).toBe(true);
  });

  it('never hammers X when pages add nothing visible', () => {
    const g = new LoadGate(cfg);
    let requests = 0;
    // The bottom stays in view for 10 minutes, every page is empty, the user never scrolls.
    for (let t = 0; t < 600_000; t += 600) {
      if (g.tryLoad(t, 0, 'f')) {
        requests++;
        g.result(0);
      }
    }
    expect(requests).toBeLessThanOrEqual(3);
  });

  it('backs off between empty pages even while the user scrolls', () => {
    const g = new LoadGate(cfg);
    const times: number[] = [];
    let scroll = 0;
    for (let t = 0; t < 60_000; t += 100) {
      scroll += 50; // keeps scrolling
      if (g.tryLoad(t, scroll, 'f')) {
        times.push(t);
        g.result(0);
      }
    }
    const gaps = times.slice(1).map((t, i) => t - times[i]);
    expect(gaps.slice(0, 3)).toEqual([2000, 4000, 8000]);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(8000);
  });

  it('counts an unanswered request as empty', () => {
    const g = new LoadGate(cfg);
    expect(g.tryLoad(0, 0, 'f')).toBe(true);
    expect(g.tryLoad(1000, 0, 'f')).toBe(false); // gap doubled to 2s
    expect(g.tryLoad(2000, 0, 'f')).toBe(true);
  });

  it('resets the per-feed counter when switching feeds', () => {
    const g = new LoadGate(cfg);
    let t = 0;
    for (let i = 0; i < 3; i++, t += 1000) {
      g.tryLoad(t, 5000, 'a');
      g.result(5);
    }
    expect(g.tryLoad(t, 5000, 'a')).toBe(false);
    expect(g.tryLoad(t, 0, 'b')).toBe(true);
  });

  it('pauses entirely, including the button, until the pause ends', () => {
    const g = new LoadGate(cfg);
    g.pause(10_000, 'HTTP 429');
    expect(g.tryLoad(0, 0, 'f')).toBe(false);
    expect(g.force(5000)).toBe(false);
    expect(g.waitingForUser(5000)).toBe(false);
    expect(g.tryLoad(10_000, 0, 'f')).toBe(true);
  });

  it('lets the "Load more" button through when waiting for the user', () => {
    const g = new LoadGate(cfg);
    for (let t = 0; t < 30_000; t += 600) if (g.tryLoad(t, 0, 'f')) g.result(0);
    expect(g.waitingForUser(30_000)).toBe(true);
    expect(g.force(30_000)).toBe(true);
  });

  it('pauses longest for rate limiting', () => {
    expect(pauseForStatus(429)).toBeGreaterThan(pauseForStatus(503));
  });
});

describe('readRate', () => {
  const headers = (h: Record<string, string>) => (name: string) => h[name] ?? null;
  it('reads X rate-limit headers', () => {
    expect(readRate(headers({ 'x-rate-limit-remaining': '42', 'x-rate-limit-reset': '1765000000' }))).toEqual({
      remaining: 42,
      reset: 1765000000,
    });
  });
  it('ignores missing or junk headers', () => {
    expect(readRate(headers({}))).toBeUndefined();
    expect(readRate(headers({ 'x-rate-limit-remaining': '3' }))).toBeUndefined();
    expect(readRate(headers({ 'x-rate-limit-remaining': 'x', 'x-rate-limit-reset': '5' }))).toBeUndefined();
  });
});
