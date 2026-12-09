/** Typed wrappers around the CustomEvents shared with the MAIN-world hook. */
import { EV_CAPTURE, EV_NAVIGATE, EV_OTHER_OP, EV_ROUTE, decodeCapture, type CaptureMeta } from '../shared/protocol';

export function onCapture(fn: (meta: CaptureMeta, body: string) => void): void {
  window.addEventListener(EV_CAPTURE, (e) => {
    const detail = (e as CustomEvent).detail;
    if (typeof detail !== 'string') return;
    const decoded = decodeCapture(detail);
    if (decoded) fn(decoded.meta, decoded.body);
  });
}

export function onRoute(fn: (path: string) => void): void {
  window.addEventListener(EV_ROUTE, (e) => {
    const detail = (e as CustomEvent).detail;
    fn(typeof detail === 'string' ? detail : location.pathname + location.search);
  });
}

/** SPA-navigates X (no page reload). */
export function navigate(path: string): void {
  window.dispatchEvent(new CustomEvent(EV_NAVIGATE, { detail: path }));
}

export function currentPath(): string {
  return location.pathname + location.search;
}

/** GraphQL operations X ran that we don't read (diagnostics). */
export function onOtherOp(fn: (name: string) => void): void {
  window.addEventListener(EV_OTHER_OP, (e) => {
    const detail = (e as CustomEvent).detail;
    if (typeof detail === 'string') fn(detail);
  });
}
