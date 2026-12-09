import { describe, expect, it } from 'vitest';
import { allowSameSiteFraming, isXUrl, stripFrameAncestors } from '../src/shared/csp';

describe('framing headers', () => {
  it('removes only frame-ancestors from CSP', () => {
    expect(stripFrameAncestors("default-src 'self'; frame-ancestors 'none'; img-src *")).toBe("default-src 'self'; img-src *");
    expect(stripFrameAncestors("frame-ancestors 'none'")).toBeNull();
  });

  it('drops X-Frame-Options and keeps other headers', () => {
    const out = allowSameSiteFraming([
      { name: 'X-Frame-Options', value: 'DENY' },
      { name: 'content-security-policy', value: "script-src 'self'; frame-ancestors 'self'" },
      { name: 'Content-Type', value: 'text/html' },
    ]);
    expect(out).toEqual([
      { name: 'content-security-policy', value: "script-src 'self'" },
      { name: 'Content-Type', value: 'text/html' },
    ]);
  });

  it('recognizes x.com / twitter.com only', () => {
    expect(isXUrl('https://x.com/home')).toBe(true);
    expect(isXUrl('https://mobile.twitter.com/')).toBe(true);
    expect(isXUrl('https://evilx.com/')).toBe(false);
    expect(isXUrl('https://x.com.evil.net/')).toBe(false);
    expect(isXUrl(undefined)).toBe(false);
  });
});
