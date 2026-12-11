/**
 * Compatibility with X-Posed (https://github.com/xaitax/x-account-location-device), which
 * shows where accounts are based and what device they post from, and hides or highlights
 * posts by country, region and other rules.
 *
 * X-Posed works on X's own page and can't see our grid (it lives in a shadow root). So for
 * every post near the viewport we put a tiny, invisible copy of its author line into the
 * page, in the markup X-Posed reads (its data-xp-* roles from X's 2026 app). X-Posed
 * then looks the author up with its own cache, pacing, rules and settings, and writes its
 * verdict onto the copy; we read that back and show it on the card. All settings stay in X-Posed.
 *
 * Contract read from X-Posed 5.0 (shared/x-layout.js, content/observer.js, content/ui.js):
 *  - it scans nodes added under <body> that match `[data-xp-author]` / `article[data-xp-post]`,
 *    and processes an author once it intersects the viewport (IntersectionObserver),
 *  - the handle is the `span[dir=ltr]` "@handle" inside the author's `[data-anchor-to-hovered-child]`,
 *    the display name a `div[dir=auto]` in a profile link, the text `div[dir=auto][lang]`,
 *  - the verdict: author `data-x-country` / `data-x-block="hide|highlight"`, article classes
 *    `x-tweet-blocked` / `x-tweet-highlighted`, article `data-x-lang-block`, and a
 *    `.x-info-badge` (`.x-flag[title] img`, `.x-device[title]`, `.x-vpn[title]`) whose click
 *    opens X-Posed's account card.
 */
import { log } from '../log';
import type { Post } from '../timeline/model';

export interface XpVerdict {
  /** Country (or region) label X-Posed shows for the flag. */
  country: string | null;
  flagSrc: string | null;
  /** E.g. "App Store (United States)". */
  device: string | null;
  /** X-Posed's "location may not be accurate" warning. */
  vpn: string | null;
  hide: boolean;
  highlight: boolean;
}

const ROOT_ID = 'neo-xposed-mirror';
const ATTR = 'data-neo-xp';
/** Mirrors kept alive (oldest dropped first); verdicts outlive them. */
const MAX_MIRRORS = 400;
/** Cards this far below the viewport are handed over in advance. */
const LOOKAHEAD = '0px 0px 150% 0px';

function el(tag: string, attrs: Record<string, string> = {}, text?: string): HTMLElement {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
}

/** A post's author line + text in the markup X-Posed reads. */
export function mirrorOf(post: Post): HTMLLIElement {
  const handle = post.author.handle;
  const li = el('li', { [ATTR]: post.id, 'data-xp-cell': '' }) as HTMLLIElement;
  li.style.cssText = 'width:16px;height:16px;overflow:hidden;flex:none;';
  const article = el('article', { 'data-xp-post': '' });
  const author = el('div', { 'data-xp-author': '' });
  const anchor = el('div', { 'data-anchor-to-hovered-child': '' });
  const nameLink = el('a', { href: `/${handle}`, tabindex: '-1' });
  nameLink.append(el('div', { dir: 'auto' }, post.author.name));
  const handleLink = el('a', { href: `/${handle}`, tabindex: '-1' });
  handleLink.append(el('span', { dir: 'ltr' }, `@${handle}`));
  anchor.append(nameLink, handleLink);
  const timeLink = el('a', { href: `/${handle}/status/${post.id}`, tabindex: '-1' });
  timeLink.append(el('time', { datetime: new Date(post.createdAt || Date.now()).toISOString() }, '·'));
  author.append(anchor, timeLink);
  const text = el('div', { dir: 'auto', lang: post.lang || 'und', 'data-xp-text': '' }, post.plain.slice(0, 1000));
  article.append(author, text);
  li.append(article);
  return li;
}

export function readVerdict(li: Element): XpVerdict | null {
  const author = li.querySelector<HTMLElement>('[data-xp-author]');
  const article = li.querySelector<HTMLElement>('article');
  if (!author || !article) return null;
  const badge = author.querySelector('.x-info-badge');
  const block = author.getAttribute('data-x-block');
  const lang = article.getAttribute('data-x-lang-block');
  // Nothing decided yet: no badge, no country attribute, no block state.
  if (!badge && !author.hasAttribute('data-x-country') && block === null && lang === null) return null;
  const flag = badge?.querySelector('.x-flag');
  return {
    country: flag?.getAttribute('title') || author.getAttribute('data-x-country') || null,
    flagSrc: flag?.querySelector('img')?.getAttribute('src') ?? null,
    device: badge?.querySelector('.x-device')?.getAttribute('title')?.replace(/^Connected via:\s*/i, '') ?? null,
    vpn: badge?.querySelector('.x-vpn')?.getAttribute('title') ?? null,
    hide: block === 'hide' || article.classList.contains('x-tweet-blocked') || lang === 'hide',
    highlight: block === 'highlight' || article.classList.contains('x-tweet-highlighted') || lang === 'highlight',
  };
}

const same = (a: XpVerdict | undefined, b: XpVerdict | null) =>
  !!a && !!b && a.country === b.country && a.flagSrc === b.flagSrc && a.device === b.device && a.vpn === b.vpn && a.hide === b.hide && a.highlight === b.highlight;

export class XPosedBridge {
  /** X-Posed is installed and running on this page. */
  present = false;
  private root: HTMLUListElement | null = null;
  private mirrors = new Map<string, HTMLLIElement>(); // post id → mirror, oldest first
  private verdicts = new Map<string, XpVerdict>();
  private postListeners = new Map<string, Set<() => void>>();
  private listeners = new Set<() => void>();
  private dirty = new Set<Element>();
  private flushQueued = false;
  private mo: MutationObserver | null = null;
  private io: IntersectionObserver | null = null;
  private tracked = new Map<Element, Post[]>();
  private wasActive = false;

  constructor(private enabled: () => boolean) {
    this.detect();
    setInterval(() => this.detect(), 2000);
  }

  get active(): boolean {
    return this.present && this.enabled();
  }

  get mirrorCount(): number {
    return this.mirrors.size;
  }

  get verdictCount(): number {
    return this.verdicts.size;
  }

  /** X-Posed's page script sets this global; its badges are a fallback sign. */
  private detect() {
    let present = false;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      present = (window as any).wrappedJSObject?.__X_POSED_INJECTED__ === true;
    } catch {
      /* ignore */
    }
    present ||= !!document.querySelector('.x-info-badge');
    if (present !== this.present) {
      this.present = present;
      log('xposed', present ? 'X-Posed detected: handing grid posts to it' : 'X-Posed not running');
      this.emit();
    }
    const active = this.active;
    if (active === this.wasActive) return;
    this.wasActive = active;
    if (!active) this.reset();
    else this.rescan();
  }

  /** Re-observing makes the IntersectionObserver report cards already in range again. */
  private rescan() {
    if (!this.io) return;
    for (const t of this.tracked.keys()) {
      this.io.unobserve(t);
      this.io.observe(t);
    }
  }

  /** The grid's scroller: cards are handed over as they come within LOOKAHEAD of it. */
  attachScroller(scroller: Element) {
    this.io?.disconnect();
    this.io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const posts = this.tracked.get(e.target);
          if (e.isIntersecting && posts) for (const p of posts) this.want(p);
        }
      },
      { root: scroller, rootMargin: LOOKAHEAD },
    );
    for (const t of this.tracked.keys()) this.io.observe(t);
  }

  track(card: Element, posts: Post[]) {
    this.tracked.set(card, posts);
    this.io?.observe(card);
  }

  untrack(card: Element) {
    this.tracked.delete(card);
    this.io?.unobserve(card);
  }

  verdict(postId: string): XpVerdict | undefined {
    return this.active ? this.verdicts.get(postId) : undefined;
  }

  /** Opens X-Posed's account card for a post's author, next to `at` (our badge). */
  openDetails(postId: string, at: DOMRect): boolean {
    const badge = this.mirrors.get(postId)?.querySelector<HTMLElement>('.x-info-badge');
    if (!badge) return false;
    // X-Posed positions its card from the badge's rect: put the (invisible) badge where ours is.
    badge.style.cssText = `position:fixed;left:${at.left}px;top:${at.top}px;width:${at.width}px;height:${at.height}px;`;
    badge.click();
    return true;
  }

  private want(post: Post) {
    if (!this.active || !post.author?.handle) return;
    const existing = this.mirrors.get(post.id);
    if (existing) {
      this.mirrors.delete(post.id); // most recently wanted goes last
      this.mirrors.set(post.id, existing);
      return;
    }
    const root = this.ensureRoot();
    const li = mirrorOf(post);
    root.append(li);
    this.mirrors.set(post.id, li);
    while (this.mirrors.size > MAX_MIRRORS) {
      const [oldId, old] = this.mirrors.entries().next().value as [string, HTMLLIElement];
      this.mirrors.delete(oldId);
      old.remove();
    }
  }

  private ensureRoot(): HTMLUListElement {
    if (this.root?.isConnected) return this.root;
    const ul = document.createElement('ul');
    ul.id = ROOT_ID;
    ul.setAttribute('aria-hidden', 'true');
    // Inside the viewport (X-Posed only processes authors it sees), but invisible and inert.
    ul.style.cssText =
      'position:fixed;left:0;top:0;width:100vw;height:100vh;margin:0;padding:0;list-style:none;display:flex;flex-wrap:wrap;align-content:flex-start;overflow:hidden;opacity:0;pointer-events:none;z-index:-1;';
    document.body.append(ul);
    this.root = ul;
    this.mo?.disconnect();
    this.mo = new MutationObserver((records) => {
      for (const r of records) {
        const li = (r.target instanceof Element ? r.target : r.target.parentElement)?.closest(`li[${ATTR}]`);
        if (li) this.dirty.add(li);
      }
      if (this.dirty.size && !this.flushQueued) {
        this.flushQueued = true;
        setTimeout(() => this.flush(), 80);
      }
    });
    this.mo.observe(ul, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-x-country', 'data-x-block', 'data-x-lang-block', 'class', 'title', 'src'],
    });
    return ul;
  }

  private flush() {
    this.flushQueued = false;
    let changed = false;
    for (const li of this.dirty) {
      const id = li.getAttribute(ATTR);
      if (!id) continue;
      const v = readVerdict(li);
      if (!v || same(this.verdicts.get(id), v)) continue;
      this.verdicts.set(id, v);
      changed = true;
      for (const fn of this.postListeners.get(id) ?? []) fn();
    }
    this.dirty.clear();
    if (changed) this.emit();
  }

  private reset() {
    if (!this.root && !this.verdicts.size) return;
    this.mo?.disconnect();
    this.root?.remove();
    this.root = null;
    this.mirrors.clear();
    this.verdicts.clear();
    this.emit();
  }

  /** Re-render one post's badge / visibility when its verdict changes. */
  subscribePost(postId: string, fn: () => void): () => void {
    let set = this.postListeners.get(postId);
    if (!set) this.postListeners.set(postId, (set = new Set()));
    set.add(fn);
    return () => {
      set.delete(fn);
      if (!set.size) this.postListeners.delete(postId);
    };
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    for (const fn of this.listeners) fn();
    for (const set of this.postListeners.values()) for (const fn of set) fn();
  }
}
