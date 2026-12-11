// @vitest-environment happy-dom
/**
 * The X-Posed hand-off (src/content/xposed/bridge.ts). X-Posed isn't a dependency, so these
 * tests restate the parts of its 5.0 contract we rely on (shared/x-layout.js,
 * content/observer.js, content/ui.js) and check our mirror and verdict reader against them.
 */
import { describe, expect, it } from 'vitest';
import type { Post } from '../src/content/timeline/model';
import { mirrorOf, readVerdict } from '../src/content/xposed/bridge';

const post: Post = {
  id: '2130406678625714275',
  author: { id: '9', name: '@decoy name', handle: 'tunahorse21', avatar: '', verified: 'none', protected: false },
  createdAt: 1765227507000,
  text: [],
  plain: 'everyday I am reminded',
  isLong: false,
  lang: 'en',
  media: [],
  counts: { replies: 0, reposts: 0, likes: 0, quotes: 0, bookmarks: 0 },
  viewer: { liked: false, reposted: false, bookmarked: false },
};

describe('mirror markup (what X-Posed reads)', () => {
  const li = mirrorOf(post);
  document.body.append(li);
  const author = li.querySelector<HTMLElement>('[data-xp-author]')!;

  it('matches X-Posed SELECTORS for cell, post, author and text', () => {
    expect(li.matches('[data-testid="cellInnerDiv"], [data-xp-cell]')).toBe(true);
    const article = li.querySelector('article[data-testid="tweet"], article[data-xp-post]');
    expect(article).not.toBeNull();
    expect(author.closest('article[data-xp-post]')).toBe(article);
    expect(li.querySelector('[data-testid="tweetText"], [data-xp-text]')?.getAttribute('lang')).toBe('en');
  });

  it('carries the handle where xwebScreenName looks: an "@handle" span[dir=ltr] in the hover anchor', () => {
    const anchor = author.querySelector('[data-anchor-to-hovered-child]')!;
    const handles = [...anchor.querySelectorAll('span[dir="ltr"]')].map((s) => /^@([A-Za-z0-9_]{1,15})$/.exec(s.textContent!.trim())?.[1]);
    // The first match wins in X-Posed, and the display name (even "@decoy name") is not a span[dir=ltr].
    expect(handles.find(Boolean)).toBe('tunahorse21');
  });

  it('carries the display name where xwebNameField looks: div[dir=auto] in a profile link', () => {
    const field = [...author.querySelectorAll('div[dir="auto"]')].find((d) => /^\/[A-Za-z0-9_]{1,15}\/?$/.test(d.closest('a[href]')?.getAttribute('href') ?? ''));
    expect(field?.textContent).toBe('@decoy name');
  });

  it("leaves a badge slot after the hover anchor (xwebBadgeSlot) and links the post's permalink", () => {
    const anchor = [...author.children].find((c) => c.matches('[data-anchor-to-hovered-child]'));
    expect(anchor?.nextElementSibling?.querySelector('time')).not.toBeNull();
    expect(li.querySelector(`a[href="/tunahorse21/status/${post.id}"]`)).not.toBeNull();
  });
});

describe('reading X-Posed verdicts', () => {
  /** What X-Posed's applyInfoToElement / createBadge leave behind. */
  function annotate(li: HTMLElement, o: { country?: string; block?: string; device?: string; vpn?: boolean; articleClass?: string; lang?: string }) {
    const author = li.querySelector<HTMLElement>('[data-xp-author]')!;
    if (o.country !== undefined) author.dataset.xCountry = o.country;
    if (o.block !== undefined) author.dataset.xBlock = o.block;
    const article = li.querySelector<HTMLElement>('article')!;
    if (o.articleClass) article.classList.add(o.articleClass);
    if (o.lang) article.dataset.xLangBlock = o.lang;
    if (o.country) {
      const badge = document.createElement('span');
      badge.className = 'x-info-badge';
      badge.innerHTML = `<button class="x-badge-details"><span class="x-flag" title="${o.country}"><img class="x-flag-emoji" src="https://abs-0.twimg.com/emoji/v2/svg/1f1f8-1f1ea.svg"></span>${
        o.device ? `<span class="x-device" title="Connected via: ${o.device}"></span>` : ''
      }${o.vpn ? '<span class="x-vpn" title="X reports that this account’s location may not be accurate."></span>' : ''}</button>`;
      author.insertBefore(badge, author.children[1] ?? null);
    }
  }

  it('is null until X-Posed has decided', () => {
    expect(readVerdict(mirrorOf(post))).toBeNull();
  });

  it('reads flag, device and location warning', () => {
    const li = mirrorOf(post);
    annotate(li, { country: 'Sweden', block: '', device: 'App Store (Sweden)', vpn: true });
    expect(readVerdict(li)).toEqual({
      country: 'Sweden',
      flagSrc: 'https://abs-0.twimg.com/emoji/v2/svg/1f1f8-1f1ea.svg',
      device: 'App Store (Sweden)',
      vpn: 'X reports that this account’s location may not be accurate.',
      hide: false,
      highlight: false,
    });
  });

  it('reads Hide and Highlight from the author, the article class, or the language filter', () => {
    const cases: [Parameters<typeof annotate>[1], 'hide' | 'highlight'][] = [
      [{ country: 'X', block: 'hide' }, 'hide'],
      [{ country: 'X', block: 'highlight' }, 'highlight'],
      [{ block: '', articleClass: 'x-tweet-blocked' }, 'hide'],
      [{ block: '', articleClass: 'x-tweet-highlighted' }, 'highlight'],
      [{ block: '', lang: 'hide' }, 'hide'],
    ];
    for (const [o, want] of cases) {
      const li = mirrorOf(post);
      annotate(li, o);
      const v = readVerdict(li)!;
      expect({ hide: v.hide, highlight: v.highlight }).toEqual({ hide: want === 'hide', highlight: want === 'highlight' });
    }
  });
});
