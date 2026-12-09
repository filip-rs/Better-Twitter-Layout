/**
 * Messages between the MAIN-world hook (runs inside X's page JS context) and our
 * isolated content script. Only strings cross the boundary (Firefox Xray-safe).
 */

/** MAIN → content: a timeline response X's own code fetched. detail = encodeCapture(...) */
export const EV_CAPTURE = 'neo:capture';
/** MAIN → content: the SPA route changed. detail = pathname + search */
export const EV_ROUTE = 'neo:route';
/** content → MAIN: navigate X's router (no reload). detail = path */
export const EV_NAVIGATE = 'neo:navigate';

/** GraphQL operations we read. Matched by name only, never by query id (which rotates). */
export const CAPTURED_OPS = [
  'HomeTimeline',
  'HomeLatestTimeline',
  'ListLatestTweetsTimeline',
  'TweetDetail',
] as const;
export type CapturedOp = (typeof CAPTURED_OPS)[number];

const OP_RE = new RegExp(`/i/api/graphql/[^/]+/(${CAPTURED_OPS.join('|')})(?:[?#]|$)`);

export function matchOp(url: string): CapturedOp | null {
  const m = OP_RE.exec(url);
  return m ? (m[1] as CapturedOp) : null;
}

export interface CaptureMeta {
  op: CapturedOp;
  /** Request `variables` (from the query string for GET, JSON body for POST). */
  variables: Record<string, unknown> | null;
  status: number;
}

/** Header JSON + '\n' + raw response body. JSON.stringify never emits a raw newline. */
export function encodeCapture(meta: CaptureMeta, body: string): string {
  return `${JSON.stringify(meta)}\n${body}`;
}

export function decodeCapture(s: string): { meta: CaptureMeta; body: string } | null {
  const i = s.indexOf('\n');
  if (i < 0) return null;
  try {
    return { meta: JSON.parse(s.slice(0, i)) as CaptureMeta, body: s.slice(i + 1) };
  } catch {
    return null;
  }
}

/** Pulls GraphQL `variables` out of a request URL and/or body. */
export function extractVariables(url: string, body: unknown): Record<string, unknown> | null {
  try {
    if (typeof body === 'string' && body.startsWith('{')) {
      const parsed = JSON.parse(body) as { variables?: unknown };
      if (parsed && typeof parsed.variables === 'object' && parsed.variables) {
        return parsed.variables as Record<string, unknown>;
      }
    }
  } catch {
    /* fall through to query string */
  }
  try {
    const raw = new URL(url, 'https://x.com').searchParams.get('variables');
    return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
