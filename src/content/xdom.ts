/**
 * Finding things in X's page, for both of X's web apps:
 *  - the old React Native Web app (data-testid everywhere: primaryColumn, cellInnerDiv, tweet…),
 *  - the 2026 app (Tailwind, almost no testids): sidebar `nav[aria-label=Primary]`, `main`,
 *    sticky `[data-top-chrome]` header, virtual `ul > li[data-index]` lists, posts as `article`
 *    (replies wrapped in `[role=link][data-href=/user/status/id]`), action buttons in
 *    `[data-engagement-action=like|retweet|bookmark|reply|share] button[aria-pressed]`,
 *    reply box `form textarea`.
 * Selectors use attributes and structure only, not visible text, except where noted.
 */
import { SEL } from './selectors';

export type EngagementKind = 'like' | 'retweet' | 'bookmark';

/** X's left sidebar nav (not ours: ours lives in a shadow root). */
export function primaryNav(doc: Document = document): HTMLElement | null {
  return (
    doc.querySelector<HTMLElement>('nav[aria-label="Primary"]') ??
    doc.querySelector<HTMLElement>('nav:has(a[href="/home"]):has(a[href="/explore"])') ??
    doc.querySelector<HTMLElement>('header[role="banner"]')
  );
}

export function mainEl(doc: Document = document): HTMLElement | null {
  return doc.querySelector<HTMLElement>('main[role="main"]') ?? doc.querySelector<HTMLElement>('main');
}

/** The whole sidebar column around X's nav (logo, nav, Post button, account menu). */
export function navColumn(doc: Document = document): HTMLElement | null {
  const nav = primaryNav(doc);
  const main = mainEl(doc);
  if (!nav) return null;
  if (!main || nav.tagName === 'HEADER') return nav;
  let col: HTMLElement = nav;
  while (col.parentElement && col.parentElement !== doc.body && !col.parentElement.contains(main)) col = col.parentElement;
  return col;
}

/** The column holding the page's content. */
export function contentColumn(doc: Document = document): HTMLElement | null {
  return doc.querySelector<HTMLElement>(SEL.primaryColumn) ?? mainEl(doc);
}

/** The page's sticky header (back button + title, or the home tabs). */
export function stickyHeader(doc: Document = document): HTMLElement | null {
  const top = doc.querySelector<HTMLElement>('main [data-top-chrome]');
  if (top) return top;
  const win = doc.defaultView;
  let el = doc.querySelector<HTMLElement>(SEL.backButton);
  for (let i = 0; el && win && i < 10; i++, el = el.parentElement) {
    if (win.getComputedStyle(el).position === 'sticky') return el;
  }
  return null;
}

/** All post articles in the page. */
function articles(root: ParentNode): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>('article')];
}

/**
 * The article showing post `id`. Replies in the new app are wrapped in an element whose
 * data-href is their own permalink; the focal post (and old-app posts) are identified by
 * a link to /status/<id> inside them.
 */
export function findPost(root: ParentNode, id: string): HTMLElement | null {
  const suffix = `/status/${id}`;
  for (const a of articles(root)) {
    const href = a.closest('[data-href]')?.getAttribute('data-href');
    if (href) {
      if (href.endsWith(suffix)) return a;
      continue;
    }
    if (a.querySelector(`a[href$="${suffix}"]`)) return a;
  }
  return null;
}

/** The list row holding a post (virtualized in both apps). */
export function postCell(article: Element): HTMLElement | null {
  return article.closest<HTMLElement>(`li[data-index], ${SEL.cell}`);
}

/** The inline reply box on a post page. */
export function replyBox(root: ParentNode): HTMLElement | null {
  return root.querySelector<HTMLElement>(`${SEL.replyComposer}, main form textarea`);
}

/** Things that belong to a rendered post; the reply box's own block contains none of them. */
export const POST_PARTS = [
  '[data-testid="User-Name"]',
  '[data-testid="tweetText"]',
  '[data-testid="tweetPhoto"]',
  '[data-testid="like"]',
  '[data-testid="unlike"]',
  '[data-testid="reply"]',
  'time',
  '[data-post-avatar]',
  '[data-engagement-action]',
  '[role="group"]',
].join(', ');

/** The like / repost / bookmark button of a post. */
export function engagementButton(article: Element, kind: EngagementKind): HTMLElement | null {
  const modern = article.querySelector<HTMLElement>(`[data-engagement-action="${kind}"] button, button[data-engagement-action="${kind}"]`);
  if (modern) return modern;
  const old: Record<EngagementKind, string[]> = {
    like: ['like', 'unlike'],
    retweet: ['retweet', 'unretweet'],
    bookmark: ['bookmark', 'removeBookmark'],
  };
  for (const id of old[kind]) {
    const b = article.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (b) return b;
  }
  return null;
}

/** Whether the button shows the action as done (liked / reposted / bookmarked); null if unknown. */
export function isPressed(btn: Element): boolean | null {
  const pressed = btn.getAttribute('aria-pressed');
  if (pressed === 'true') return true;
  if (pressed === 'false') return false;
  const tid = btn.getAttribute('data-testid');
  if (tid === 'unlike' || tid === 'unretweet' || tid === 'removeBookmark') return true;
  if (tid === 'like' || tid === 'retweet' || tid === 'bookmark') return false;
  return null;
}

/** The repost menu's confirm item ("Repost" / "Undo repost"). */
export function repostMenuItem(doc: Document): HTMLElement | null {
  return (
    doc.querySelector<HTMLElement>(`[data-testid="retweetConfirm"], [data-testid="unretweetConfirm"]`) ??
    doc.querySelector<HTMLElement>('[role="menu"] [role="menuitem"]')
  );
}

/** An open dialog of X's (compose, media viewer, menus that trap focus…). */
export function openDialog(doc: Document = document): Element | null {
  return doc.querySelector('#layers [aria-modal="true"], [role="dialog"][aria-modal="true"], dialog[open], [role="alertdialog"]');
}

/* ---------------------------------------------------------------- sidebar info */

const RESERVED = new Set(['home', 'explore', 'notifications', 'messages', 'search', 'settings', 'compose', 'i', 'jobs', 'communities']);

export interface NativeNav {
  home: HTMLElement | null;
  explore: HTMLElement | null;
  notifications: HTMLElement | null;
  messages: HTMLElement | null;
  profile: HTMLAnchorElement | null;
  post: HTMLElement | null;
  account: HTMLElement | null;
}

export function nativeNav(doc: Document = document): NativeNav {
  const nav = primaryNav(doc);
  const col = navColumn(doc);
  const q = <T extends HTMLElement>(...sels: string[]) => {
    for (const s of sels) {
      const el = (nav ?? doc).querySelector<T>(s) ?? (col ?? doc).querySelector<T>(s);
      if (el) return el;
    }
    return null;
  };
  let profile = q<HTMLAnchorElement>(SEL.nav.profile);
  if (!profile && nav) {
    profile =
      [...nav.querySelectorAll<HTMLAnchorElement>('a[href^="/"]')].find((a) => {
        const seg = (a.getAttribute('href') ?? '').slice(1);
        return /^[A-Za-z0-9_]{1,15}$/.test(seg) && !RESERVED.has(seg.toLowerCase());
      }) ?? null;
  }
  return {
    home: q(SEL.nav.home, 'a[href="/home"]'),
    explore: q(SEL.nav.explore, 'a[href="/explore"]'),
    notifications: q(SEL.nav.notifications, 'a[href="/notifications"]'),
    messages: q(SEL.nav.messages, 'a[href="/i/chat"]', 'a[href^="/messages"]'),
    profile,
    post: q(SEL.nav.post, '#sidebar-compose-post', 'a[href="/compose/post"]'),
    account: q(SEL.nav.account, 'button[aria-label="Account menu"]') ?? col?.querySelector<HTMLElement>('button:has(img)') ?? null,
  };
}

/** Unread count shown on a nav link (old: in aria-label; new: a badge span labelled with the number). */
export function badgeCount(link: Element | null): number {
  if (!link) return 0;
  for (const s of link.querySelectorAll('[aria-label]')) {
    const v = s.getAttribute('aria-label') ?? '';
    if (/^\d+\+?$/.test(v)) return Number.parseInt(v, 10);
  }
  const m = /(\d+)/.exec(link.getAttribute('aria-label') ?? '');
  return m ? Number(m[1]) : 0;
}
