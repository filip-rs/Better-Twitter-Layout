/**
 * Masonry placement: each item goes into the currently shortest column.
 * Placement is sticky: once placed, an item never moves, unless the column count
 * changes or items before it disappear (then everything is re-placed in order).
 */

export interface Placement {
  cols: number;
  /** keys in placement order */
  order: string[];
  col: Map<string, number>;
  heights: number[];
}

export function emptyPlacement(cols: number): Placement {
  return { cols, order: [], col: new Map(), heights: new Array(cols).fill(0) };
}

/** True if `keys` extends `placed` (same prefix), so placement can be incremental. */
export function isExtension(placed: string[], keys: string[]): boolean {
  if (keys.length < placed.length) return false;
  for (let i = 0; i < placed.length; i++) if (placed[i] !== keys[i]) return false;
  return true;
}

function shortest(heights: number[]): number {
  let best = 0;
  for (let i = 1; i < heights.length; i++) if (heights[i] < heights[best] - 0.5) best = i;
  return best;
}

/**
 * Places `keys` (in display order). Reuses `prev` when it is a prefix with the same
 * column count; otherwise starts over. `heightOf` must return a height for every key.
 */
export function place(
  prev: Placement | null,
  keys: string[],
  cols: number,
  heightOf: (key: string) => number,
  gap = 0,
): Placement {
  let p: Placement;
  if (prev && prev.cols === cols && isExtension(prev.order, keys)) {
    p = { cols, order: [...prev.order], col: new Map(prev.col), heights: [...prev.heights] };
  } else {
    p = emptyPlacement(cols);
  }
  for (let i = p.order.length; i < keys.length; i++) {
    const k = keys[i];
    const c = shortest(p.heights);
    p.col.set(k, c);
    p.order.push(k);
    p.heights[c] += heightOf(k) + gap;
  }
  return p;
}

/** Recomputes column heights from measured item heights (after images/expansions resize). */
export function remeasure(p: Placement, heightOf: (key: string) => number, gap = 0): void {
  p.heights = new Array(p.cols).fill(0);
  for (const k of p.order) p.heights[p.col.get(k) ?? 0] += heightOf(k) + gap;
}

export function columnCount(width: number, minColWidth: number, maxCols: number, gap: number): number {
  const fit = Math.floor((width + gap) / (minColWidth + gap));
  return Math.max(1, Math.min(maxCols, fit));
}
