/**
 * Drives an inline-thread iframe (x.com/i/status/<id> under a grid card) from the top
 * window. The frame is same-origin, so we reach into its document directly instead of
 * relying on our content script running inside it. Every tick we:
 *  - mark the document as embed mode and make sure the stripping CSS is in it,
 *  - hide X's sidebar, right column and sticky page header (inline styles, so a refused
 *    stylesheet doesn't matter),
 *  - hide the post itself and the conversation above it (the card already shows the post),
 *    leaving X's reply box and the replies,
 *  - report the content height, and hand navigation to other pages back to the top window,
 *  - focus the reply box once when the user clicked "reply".
 * Works with both of X's web apps (see xdom.ts).
 */
import { log } from '../log';
import { SEL } from '../selectors';
import { POST_PARTS, contentColumn, findPost, mainEl, navColumn, postCell, replyBox, stickyHeader } from '../xdom';
import embedCss from './embed.css';

/** Routes that may stay inside the inline frame: other posts of the thread, and modals. */
const STAY_RE = /^\/([^/]+\/status\/\d+|i\/status\/\d+|i\/web\/status\/\d+|compose\/|i\/flow\/|intent\/)/;
const HIDE_ATTR = 'data-neo-hide';
const STYLE_ID = 'neo-embed-style';
const TICK_MS = 250;
/** Show the frame anyway if we never manage to find the post in it. */
const READY_TIMEOUT = 8000;
/** X's page chrome around the conversation (besides the nav column). */
const CHROME = '[data-testid="sidebarColumn"], [data-testid="BottomBar"], [data-testid="DMDrawer"], [data-bottom-bar], main ~ aside, aside:has(input[type="search"])';

export function statusIdOf(path: string): string | null {
  return /\/status\/(\d+)/.exec(path)?.[1] ?? null;
}

function hide(el: HTMLElement) {
  if (el.style.getPropertyValue('display') !== 'none' || el.style.getPropertyPriority('display') !== 'important') {
    el.style.setProperty('display', 'none', 'important');
  }
}

function setImportant(el: HTMLElement, prop: string, value: string) {
  if (el.style.getPropertyValue(prop) !== value) el.style.setProperty(prop, value, 'important');
}

/** The largest block around the reply box that holds nothing of the post itself. */
function composerBlock(composer: Element, stop: Element): HTMLElement {
  let el = composer;
  while (el.parentElement && el.parentElement !== stop && !el.parentElement.querySelector(POST_PARTS)) el = el.parentElement;
  return el as HTMLElement;
}

/** Elements to hide so that only the reply box and the replies remain; plus the reply box block to keep shown. */
export function planHiding(focal: HTMLElement): { hide: HTMLElement[]; keep: HTMLElement | null } {
  const cell = postCell(focal);
  if (!cell) return { hide: [focal], keep: null };
  const out: HTMLElement[] = [];
  // The conversation above the post (when it is itself a reply).
  for (let c = cell.previousElementSibling; c; c = c.previousElementSibling) out.push(c as HTMLElement);
  const composer = replyBox(cell);
  if (!composer) {
    out.push(cell); // the reply box has its own row (or there is none)
    return { hide: out, keep: null };
  }
  // The reply box lives inside the post's row: hide everything in the row around it.
  const block = composerBlock(composer, cell);
  for (let el: Element = block; el !== cell && el.parentElement; el = el.parentElement) {
    for (const sib of el.parentElement.children) if (sib !== el) out.push(sib as HTMLElement);
  }
  return { hide: out, keep: block };
}

export interface EmbedOptions {
  postId: string;
  reply: boolean;
  onHeight: (h: number) => void;
  /** The frame looks right (or we gave up trying): show it. */
  onReady: () => void;
  /** The user clicked through to a page that belongs in the main window. */
  onNavigate: (path: string) => void;
}

export function attachEmbed(iframe: HTMLIFrameElement, opts: EmbedOptions): () => void {
  const started = Date.now();
  let ready = false;
  let lastH = 0;
  let lastDoc: Document | null = null;
  let lastPath = '';
  let userScrolled = false;
  let focused = !opts.reply;

  const markUser = () => {
    userScrolled = true;
  };
  const becomeReady = (why: string, doc: Document | null) => {
    if (ready) return;
    ready = true;
    opts.onReady();
    if (!doc) {
      log('thread', `frame shown without changes (${why}): its document can't be reached from the main page`);
      return;
    }
    const col = contentColumn(doc);
    log(
      'thread',
      `frame ready (${why}) after ${Date.now() - started}ms · ${doc.location.pathname} · post ${
        col && findPost(col, opts.postId) ? 'found' : 'missing'
      } · reply box ${col && replyBox(col) ? 'found' : 'missing'} · X nav ${navColumn(doc) ? 'found' : 'missing'}`,
    );
  };

  /** Once per document: mark it, add our CSS, watch for the user scrolling it. */
  const setupDoc = (doc: Document) => {
    const root = doc.documentElement;
    if (root.getAttribute('data-neo') !== 'embed') root.setAttribute('data-neo', 'embed');
    if (!doc.getElementById(STYLE_ID) && (doc.head || doc.body)) {
      const style = doc.createElement('style');
      style.id = STYLE_ID;
      style.textContent = embedCss;
      (doc.head ?? root).appendChild(style);
    }
    if (doc !== lastDoc) {
      lastDoc = doc;
      userScrolled = false;
      const win = doc.defaultView;
      for (const ev of ['wheel', 'touchstart', 'keydown', 'mousedown']) win?.addEventListener(ev, markUser, { passive: true, capture: true });
    }
  };

  /** X's chrome off, the content column as wide as the frame. */
  const stripChrome = (doc: Document) => {
    const nav = navColumn(doc);
    if (nav) hide(nav);
    for (const el of doc.querySelectorAll<HTMLElement>(CHROME)) hide(el);
    const header = stickyHeader(doc);
    if (header) hide(header);
    const main = mainEl(doc);
    if (!main) return;
    // New app: a centered grid capped by --x-main-column-width / max-width. Old app: fixed-width divs.
    for (let el: HTMLElement | null = main; el && el !== doc.body; el = el.parentElement) {
      setImportant(el, 'max-width', 'none');
      setImportant(el, '--x-main-column-width', '100%');
    }
    setImportant(main, 'width', '100%');
    for (const el of main.querySelectorAll<HTMLElement>(`:scope > div, :scope > div > div, :scope > div > div > div, ${SEL.primaryColumn}`)) {
      setImportant(el, 'width', '100%');
      setImportant(el, 'max-width', 'none');
    }
  };

  /** Virtual lists place rows with absolute offsets: pull the list up over hidden rows it hasn't re-measured. */
  const closeGap = (list: HTMLElement | null, hidden: Set<HTMLElement>) => {
    if (!list) return;
    const shown = [...list.children].find((c) => !hidden.has(c as HTMLElement) && (c as HTMLElement).offsetHeight > 0);
    const gap = shown ? Math.round(shown.getBoundingClientRect().top - list.getBoundingClientRect().top) : 0;
    const want = hidden.size && gap > 2 ? `-${gap}px` : '';
    if (list.style.marginTop !== want) list.style.marginTop = want;
  };

  const tick = () => {
    let doc: Document | null = null;
    try {
      doc = iframe.contentDocument;
    } catch {
      doc = null;
    }
    if (!doc?.documentElement) {
      if (!ready && Date.now() - started > READY_TIMEOUT) becomeReady('frame not reachable', null);
      return;
    }
    const win = doc.defaultView;
    if (!win || win.location.href === 'about:blank') return; // not loaded yet
    setupDoc(doc);

    // Navigation inside the frame: other posts stay, anything else goes to the main window.
    const path = win.location.pathname + win.location.search;
    if (path !== lastPath) {
      const prev = lastPath;
      lastPath = path;
      if (prev && !STAY_RE.test(win.location.pathname)) {
        win.history.back();
        opts.onNavigate(path);
        return;
      }
    }

    stripChrome(doc);

    // Hide the post itself, but only on the post the card shows (not after clicking into a reply).
    const col = contentColumn(doc);
    const onRoot = statusIdOf(win.location.pathname) === opts.postId;
    const focal = onRoot && col ? (findPost(col, opts.postId) ?? col.querySelector<HTMLElement>(SEL.focalTweet)) : null;
    const p = focal ? planHiding(focal) : { hide: [], keep: null };
    const want = new Set(p.hide);
    for (const el of doc.querySelectorAll<HTMLElement>(`[${HIDE_ATTR}]`)) {
      if (want.has(el)) continue;
      el.removeAttribute(HIDE_ATTR);
      el.style.removeProperty('display');
    }
    for (const el of want) {
      if (!el.hasAttribute(HIDE_ATTR)) el.setAttribute(HIDE_ATTR, '');
      hide(el);
    }
    // The new app hides the inline reply box below its "sm" breakpoint; we want it at any width.
    if (p.keep && win.getComputedStyle(p.keep).display === 'none') setImportant(p.keep, 'display', 'flex');
    closeGap(focal ? (postCell(focal)?.parentElement ?? null) : null, want);
    // X scrolls to the post on load, which would skip the first replies once it is hidden.
    if (want.size && !userScrolled && win.scrollY > 0) win.scrollTo(0, 0);

    const composer = col ? replyBox(col) : null;
    if (!focused && composer) {
      focused = true;
      composer.focus();
      composer.click();
    }

    if (!ready) {
      if (want.size) becomeReady('post hidden', doc);
      else if (!onRoot) becomeReady('another page', doc);
      else if (Date.now() - started > READY_TIMEOUT) becomeReady('timed out looking for the post', doc);
    }

    if (col) {
      const region = col.querySelector<HTMLElement>('section') ?? col;
      const h = Math.ceil(region.getBoundingClientRect().bottom + win.scrollY);
      if (h > 0 && Math.abs(h - lastH) > 2) {
        lastH = h;
        opts.onHeight(h);
      }
    }
  };

  const onLoad = () => tick();
  iframe.addEventListener('load', onLoad);
  const timer = setInterval(() => {
    try {
      tick();
    } catch (err) {
      log('thread', `frame tick failed: ${(err as Error).message}`);
    }
  }, TICK_MS);
  return () => {
    clearInterval(timer);
    iframe.removeEventListener('load', onLoad);
  };
}
