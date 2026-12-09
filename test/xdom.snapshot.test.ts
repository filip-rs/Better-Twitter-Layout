// @vitest-environment happy-dom
/**
 * X's 2026 web app markup, checked against a real page snapshot (debug panel → Save snapshot).
 * The snapshot holds a private timeline, so it lives in the git-ignored test/fixtures/captured/
 * and these tests are skipped when it isn't there.
 */
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { planHiding } from '../src/content/embed/controller';
import { badgeCount, engagementButton, findPost, isPressed, mainEl, nativeNav, navColumn, postCell, replyBox, stickyHeader } from '../src/content/xdom';

const FILE = 'test/fixtures/captured/x2026-snapshot.html';
const FOCAL = '2130406678625714275';
const REPLY = '2130408471476736173';

function docs(): { main: Document; frame: Document } {
  const parts = readFileSync(FILE, 'utf8').split(/<!-- (?:NEO THREAD FRAME|NeoTwitter page snapshot)[^>]*-->/);
  const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');
  return { main: parse(parts[1]), frame: parse(parts[2]) };
}

describe.skipIf(!existsSync(FILE))('X 2026 app markup (real snapshot)', () => {
  const { main, frame } = existsSync(FILE) ? docs() : ({} as ReturnType<typeof docs>);

  it('finds the focal post and a reply by id', () => {
    const focal = findPost(frame, FOCAL);
    expect(focal?.tagName).toBe('ARTICLE');
    expect(focal?.closest('[data-href]')).toBeNull();
    const reply = findPost(frame, REPLY);
    expect(reply).not.toBe(focal);
    expect(reply?.closest('[data-href]')?.getAttribute('data-href')).toContain(REPLY);
  });

  it('finds the row, reply box, header and X sidebar column', () => {
    const focal = findPost(frame, FOCAL)!;
    expect(postCell(focal)?.getAttribute('data-index')).toBe('0');
    expect(replyBox(frame)?.tagName).toBe('TEXTAREA');
    expect(stickyHeader(frame)?.hasAttribute('data-top-chrome')).toBe(true);
    const col = navColumn(frame)!;
    expect(col.querySelector('nav')).not.toBeNull();
    expect(col.contains(mainEl(frame)!)).toBe(false);
  });

  it('hides the post around the reply box, keeping the box', () => {
    const focal = findPost(frame, FOCAL)!;
    const { hide, keep } = planHiding(focal);
    expect(keep?.querySelector('form textarea')).not.toBeNull();
    const hidden = (el: Element | null) => !!el && hide.some((h) => h.contains(el));
    // Gone: avatar, text, media, actions. Kept: the reply box.
    expect(hidden(focal.querySelector('[data-post-avatar]'))).toBe(true);
    expect(hidden(focal.querySelector('[role="group"]'))).toBe(true);
    expect(hidden(focal.querySelector('a[data-engagement-action="media"]'))).toBe(true);
    expect(hidden(keep)).toBe(false);
    expect(hide.some((h) => h.contains(keep!))).toBe(false);
    // Replies (other rows) untouched.
    expect(hidden(findPost(frame, REPLY))).toBe(false);
  });

  it('reads engagement buttons and their state', () => {
    const focal = findPost(frame, FOCAL)!;
    for (const kind of ['like', 'retweet', 'bookmark'] as const) {
      const b = engagementButton(focal, kind);
      expect(b?.tagName).toBe('BUTTON');
      expect(isPressed(b!)).toBe(false);
    }
    const reply = findPost(frame, REPLY)!;
    expect(engagementButton(reply, 'bookmark')?.tagName).toBe('BUTTON');
  });

  it("reads X's sidebar: profile, chat, post button, account, badges", () => {
    const n = nativeNav(main);
    expect(n.home?.getAttribute('href')).toBe('/home');
    expect(n.profile?.getAttribute('href')).toMatch(/^\/[A-Za-z0-9_]+$/);
    expect(n.messages?.getAttribute('href')).toBe('/i/chat');
    expect(n.post?.getAttribute('href')).toBe('/compose/post');
    expect(n.account?.querySelector('img')).not.toBeNull();
    expect(n.account?.textContent).toContain('@');
    expect(badgeCount(n.notifications)).toBe(1);
  });

  // happy-dom treats `:has(> a > b)` like `:has(a b)`, so check the structure the selectors
  // in layout.css describe by hand (Firefox evaluates them properly).
  it('layout.css selectors describe the real sidebar, right column and container', () => {
    const kids = (el: Element | null | undefined, tag: string) => [...(el?.children ?? [])].filter((c) => c.tagName === tag.toUpperCase());
    // div:has(> div > div > nav[aria-label="Primary"]) → X's sidebar column
    const col = navColumn(main)!;
    const viaChain = kids(col, 'div').some((a) => kids(a, 'div').some((b) => kids(b, 'nav').some((n) => n.getAttribute('aria-label') === 'Primary')));
    expect(viaChain).toBe(true);
    // div:has(> main) > aside → the right column, a sibling of <main>
    const m = mainEl(main)!;
    expect(kids(m.parentElement, 'aside')).toHaveLength(1);
    // div:has(> div > main) → the page container, two levels above <main>
    expect(m.parentElement?.parentElement?.tagName).toBe('DIV');
    expect(m.parentElement?.parentElement?.contains(col)).toBe(true);
  });
});
