/**
 * Runs in X's own JS context (MAIN world) at document_start, in every x.com frame.
 *
 * 1. Passively copies the JSON of timeline requests that X's own code makes.
 *    We never issue X API calls ourselves (X requires a per-request transaction id).
 * 2. Reports SPA route changes.
 * 3. Performs SPA navigation on request (pushState + popstate, which X's router follows).
 */
import {
  EV_CAPTURE,
  EV_NAVIGATE,
  EV_OTHER_OP,
  EV_ROUTE,
  HOOK_ATTR,
  encodeCapture,
  extractVariables,
  graphqlOpName,
  matchOp,
  readRate,
  type CaptureMeta,
  type CapturedOp,
} from '../shared/protocol';

declare global {
  interface Window {
    __neoHooked?: boolean;
  }
  interface XMLHttpRequest {
    __neoUrl?: string;
  }
}

(() => {
  if (window.__neoHooked) return;
  window.__neoHooked = true;

  const emit = (name: string, detail: string) => {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  };
  document.documentElement?.setAttribute(HOOK_ATTR, '1');

  /** Unread GraphQL operations, reported once each (shows in the debug report if X renames things). */
  const otherOps = new Set<string>();
  const noteOther = (url: string) => {
    const name = graphqlOpName(url);
    if (!name || otherOps.has(name) || otherOps.size > 60) return;
    otherOps.add(name);
    emit(EV_OTHER_OP, name);
  };

  const report = (op: CapturedOp, url: string, reqBody: unknown, status: number, text: string, rate: CaptureMeta['rate']) => {
    try {
      emit(EV_CAPTURE, encodeCapture({ op, variables: extractVariables(url, reqBody), status, rate }, text));
    } catch {
      /* never break X */
    }
  };

  // --- XMLHttpRequest -------------------------------------------------------
  const xhrOpen = XMLHttpRequest.prototype.open;
  const xhrSend = XMLHttpRequest.prototype.send;

  XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, ...args: unknown[]) {
    try {
      this.__neoUrl = String(args[1]);
    } catch {
      /* ignore */
    }
    return (xhrOpen as (...a: unknown[]) => void).apply(this, args);
  } as typeof XMLHttpRequest.prototype.open;

  XMLHttpRequest.prototype.send = function (this: XMLHttpRequest, body?: Document | XMLHttpRequestBodyInit | null) {
    const url = this.__neoUrl;
    const op = url ? matchOp(url) : null;
    if (!op && url) noteOther(url);
    if (op && url) {
      this.addEventListener('load', () => {
        try {
          let text: string | null = null;
          if (this.responseType === '' || this.responseType === 'text') text = this.responseText;
          else if (this.responseType === 'json') text = JSON.stringify(this.response);
          if (text !== null) report(op, url, body, this.status, text, readRate((h) => this.getResponseHeader(h)));
        } catch {
          /* ignore */
        }
      });
    }
    return xhrSend.call(this, body);
  };

  // --- fetch ----------------------------------------------------------------
  const origFetch = window.fetch;
  window.fetch = function (this: unknown, input: RequestInfo | URL, init?: RequestInit) {
    const promise = origFetch.call(this ?? window, input, init);
    try {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const op = matchOp(url);
      if (!op) noteOther(url);
      if (op) {
        promise
          .then((res) =>
            res
              .clone()
              .text()
              .then((text) => report(op, url, init?.body, res.status, text, readRate((h) => res.headers.get(h)))),
          )
          .catch(() => {});
      }
    } catch {
      /* ignore */
    }
    return promise;
  } as typeof window.fetch;

  // --- routes ---------------------------------------------------------------
  const emitRoute = () => emit(EV_ROUTE, location.pathname + location.search);
  for (const key of ['pushState', 'replaceState'] as const) {
    const orig = history[key];
    history[key] = function (this: History, ...args: Parameters<History['pushState']>) {
      const r = orig.apply(this, args);
      emitRoute();
      return r;
    };
  }
  window.addEventListener('popstate', emitRoute);

  // --- navigation requests from the content script ---------------------------
  window.addEventListener(EV_NAVIGATE, (e) => {
    const path = String((e as CustomEvent).detail ?? '');
    if (!path.startsWith('/')) return;
    if (location.pathname + location.search === path) return;
    // X's router (history v4 style) reads `key`/`state` from the entry.
    const state = { key: Math.random().toString(36).slice(2, 8), state: {} };
    history.pushState(state, '', path);
    window.dispatchEvent(new PopStateEvent('popstate', { state }));
  });
})();
