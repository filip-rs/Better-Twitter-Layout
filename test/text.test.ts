import { describe, expect, it } from 'vitest';
import { buildText, decodeHtml } from '../src/content/timeline/text';

describe('buildText', () => {
  it('decodes HTML entities', () => {
    expect(decodeHtml('a &lt;b&gt; &amp;&amp; &quot;c&quot; &#39;d&#39;')).toBe('a <b> && "c" \'d\'');
  });

  it('does not link emails, html entities or numeric-only hashtags', () => {
    const { parts } = buildText('mail me@site.com &#39;quoted&#39; #1 #ok', { entities: { hashtags: [{ text: 'ok' }] } });
    expect(parts.filter((p) => p.t !== 'text')).toEqual([{ t: 'hashtag', text: '#ok', tag: 'ok' }]);
  });

  it('only links mentions/hashtags present in entities when entities are given', () => {
    const { parts } = buildText('@real @fake #yes #no', {
      entities: { user_mentions: [{ screen_name: 'Real' }], hashtags: [{ text: 'yes' }] },
    });
    expect(parts.filter((p) => p.t !== 'text').map((p) => p.text)).toEqual(['@real', '#yes']);
  });

  it('handles astral characters in the display offset', () => {
    // "@a " is 3 code points; the emoji is 1 code point but 2 UTF-16 units.
    const { plain } = buildText('@a 😀 hi', { displayStart: 3, entities: {} });
    expect(plain).toBe('😀 hi');
  });

  it('trims trailing punctuation from raw links and maps t.co links', () => {
    const { parts } = buildText('see https://t.co/x, ok', {
      entities: { urls: [{ url: 'https://t.co/x', expanded_url: 'https://a.example/long', display_url: 'a.example/long' }] },
    });
    expect(parts).toEqual([
      { t: 'text', text: 'see ' },
      { t: 'link', text: 'a.example/long', href: 'https://a.example/long' },
      { t: 'text', text: ', ok' },
    ]);
  });

  it('removes dropped urls (media / quote permalinks)', () => {
    expect(buildText('pic https://t.co/m', { dropUrls: ['https://t.co/m'] }).plain).toBe('pic');
  });
});
