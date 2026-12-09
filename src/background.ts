/**
 * Background script. Its only job: allow x.com pages to be framed *by x.com itself*.
 * Inline threads and the hidden action worker are same-origin iframes of x.com, which
 * X normally forbids via X-Frame-Options / CSP frame-ancestors.
 * Framing from any other site stays blocked.
 */
import { allowSameSiteFraming, isXUrl } from './shared/csp';

/** Firefox passes the frame's ancestors; the bundled types don't declare it. */
type Details = browser.webRequest._OnHeadersReceivedDetails & { frameAncestors?: { url: string; frameId: number }[] };

browser.webRequest.onHeadersReceived.addListener(
  (details: Details) => {
    const ancestors = details.frameAncestors ?? [];
    if (details.type !== 'sub_frame' || ancestors.length === 0) return {};
    if (!ancestors.every((a) => isXUrl(a.url))) return {};
    if (!details.responseHeaders) return {};
    return { responseHeaders: allowSameSiteFraming(details.responseHeaders) };
  },
  { urls: ['https://x.com/*', 'https://twitter.com/*'], types: ['sub_frame'] },
  ['blocking', 'responseHeaders'],
);
