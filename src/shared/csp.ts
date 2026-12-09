/** Header helpers for letting x.com frame itself (inline threads + action worker). */

export interface HttpHeader {
  name: string;
  value?: string;
}

/** Removes the `frame-ancestors` directive from a CSP header value. Returns null if nothing is left. */
export function stripFrameAncestors(csp: string): string | null {
  const kept = csp
    .split(';')
    .map((d) => d.trim())
    .filter((d) => d.length > 0 && !/^frame-ancestors(\s|$)/i.test(d));
  return kept.length ? kept.join('; ') : null;
}

/** Drops X-Frame-Options and the CSP frame-ancestors directive; leaves everything else untouched. */
export function allowSameSiteFraming(headers: HttpHeader[]): HttpHeader[] {
  const out: HttpHeader[] = [];
  for (const h of headers) {
    const name = h.name.toLowerCase();
    if (name === 'x-frame-options') continue;
    if ((name === 'content-security-policy' || name === 'content-security-policy-report-only') && h.value) {
      const value = stripFrameAncestors(h.value);
      if (value) out.push({ name: h.name, value });
      continue;
    }
    out.push(h);
  }
  return out;
}

export function isXUrl(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const host = new URL(url).hostname;
    return host === 'x.com' || host === 'twitter.com' || host.endsWith('.x.com') || host.endsWith('.twitter.com');
  } catch {
    return false;
  }
}
