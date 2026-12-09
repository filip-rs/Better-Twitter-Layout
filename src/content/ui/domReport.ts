/**
 * Structure of X's page for bug reports: element tags, roles and data-testids only,
 * never text. Used to fix selectors when X changes its markup.
 */
import { FRAME_ATTR } from '../../shared/frames';
import { HOOK_ATTR } from '../../shared/protocol';
import { SEL } from '../selectors';

/** The selectors we depend on, and how many matches each has. */
const PROBES: [string, string][] = [
  ['main', 'main[role="main"]'],
  ['banner (X nav)', 'header[role="banner"]'],
  ['any nav', 'nav, [role="navigation"]'],
  ['primaryColumn', SEL.primaryColumn],
  ['sidebarColumn', '[data-testid="sidebarColumn"]'],
  ['tablist', '[role="tablist"]'],
  ['cells', SEL.cell],
  ['posts', SEL.tweet],
  ['focal post (tabindex -1)', SEL.focalTweet],
  ['back button', SEL.backButton],
  ['reply box', SEL.replyComposer],
  ['home link', SEL.nav.home],
  // X's 2026 app
  ['primary nav', 'nav[aria-label="Primary"]'],
  ['top chrome', '[data-top-chrome]'],
  ['list rows', 'li[data-index]'],
  ['articles', 'article'],
  ['form textarea', 'main form textarea'],
  ['engagement buttons', '[data-engagement-action] button'],
  ['dialogs', '[role="dialog"], dialog[open]'],
];

function label(el: Element): string {
  let s = el.tagName.toLowerCase();
  const role = el.getAttribute('role');
  const tid = el.getAttribute('data-testid');
  if (role) s += `[role=${role}]`;
  if (tid) s += `[testid=${tid}]`;
  if (el.getAttribute('tabindex') === '-1' && el.tagName === 'ARTICLE') s += '[tabindex=-1]';
  return s;
}

/** html > … > el, collapsing runs of anonymous divs ("div×4"). */
function chain(el: Element | null): string {
  const parts: string[] = [];
  for (let e = el; e && e.tagName !== 'HTML'; e = e.parentElement) parts.unshift(label(e));
  const out: string[] = [];
  for (const p of parts) {
    const last = out[out.length - 1];
    const m = last && /^(.*)×(\d+)$/.exec(last);
    if (p === 'div' && last === 'div') out[out.length - 1] = 'div×2';
    else if (p === 'div' && m && m[1] === 'div') out[out.length - 1] = `div×${Number(m[2]) + 1}`;
    else out.push(p);
  }
  return out.join(' > ');
}

export function describeDocument(doc: Document, indent = '  '): string[] {
  const lines: string[] = [];
  const root = doc.documentElement;
  lines.push(
    `${indent}url: ${doc.location?.pathname ?? '?'} · html data-neo=${root.getAttribute('data-neo') ?? '∅'} · page hook ${
      root.hasAttribute(HOOK_ATTR) ? 'yes' : 'no'
    } · embed style ${doc.getElementById('neo-embed-style') ? 'yes' : 'no'}`,
  );
  lines.push(`${indent}matches: ${PROBES.map(([name, sel]) => `${name}=${doc.querySelectorAll(sel).length}`).join(' · ')}`);
  const anchors: [string, Element | null][] = [
    ['first post', doc.querySelector(SEL.tweet)],
    ['back button', doc.querySelector(SEL.backButton)],
    ['reply box', doc.querySelector(SEL.replyComposer)],
    ['first tab', doc.querySelector('[role="tablist"] [role="tab"]')],
    ['home link', doc.querySelector('a[href="/home"]')],
  ];
  for (const [name, el] of anchors) lines.push(`${indent}${name}: ${el ? chain(el) : 'none'}`);
  const ids = new Map<string, number>();
  for (const el of doc.querySelectorAll('[data-testid]')) {
    const id = el.getAttribute('data-testid')!;
    ids.set(id, (ids.get(id) ?? 0) + 1);
  }
  const list = [...ids.entries()].sort((a, b) => a[0].localeCompare(b[0])).slice(0, 150);
  lines.push(`${indent}testids (${ids.size}): ${list.map(([k, n]) => (n > 1 ? `${k}×${n}` : k)).join(', ')}`);
  return lines;
}

/** Our inline thread iframes: they live inside our shadow root, out of document.querySelectorAll's reach. */
export function threadFrames(): HTMLIFrameElement[] {
  const sel = `iframe[${FRAME_ATTR}="thread"]`;
  const shadow = document.getElementById('neo-root')?.shadowRoot;
  return [...document.querySelectorAll<HTMLIFrameElement>(sel), ...(shadow ? shadow.querySelectorAll<HTMLIFrameElement>(sel) : [])];
}

/** The top page plus every inline thread frame. */
export function domReport(): string[] {
  const lines = ['page structure (tags/roles/testids only):', ...describeDocument(document)];
  const frames = threadFrames();
  if (!frames.length) lines.push('thread frames: none open');
  frames.forEach((f, i) => {
    let doc: Document | null = null;
    let err = '';
    try {
      doc = f.contentDocument;
    } catch (e) {
      err = (e as Error).message;
    }
    lines.push(`thread frame ${i + 1}: src=${f.getAttribute('src')} · name=${f.name} · ${doc ? 'reachable' : `NOT reachable ${err}`}`);
    if (doc?.documentElement) lines.push(...describeDocument(doc, '    '));
  });
  return lines;
}

/** X's page without scripts, styles or our own UI. */
function cleanHtml(doc: Document): string {
  const clone = doc.documentElement.cloneNode(true) as HTMLElement;
  for (const el of clone.querySelectorAll('script, style, link, noscript, #neo-root, iframe, svg path')) el.remove();
  return clone.outerHTML;
}

/**
 * Saves the main page and any open inline thread as one HTML file (Downloads folder),
 * for fixing selectors after X changes its markup. Contains what X rendered, minus scripts/styles.
 */
export function saveSnapshot(): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const parts = [`<!-- NeoTwitter page snapshot ${stamp} · main page ${location.pathname} -->`, cleanHtml(document)];
  for (const f of threadFrames()) {
    let doc: Document | null = null;
    try {
      doc = f.contentDocument;
    } catch {
      doc = null;
    }
    parts.push(`<!-- NEO THREAD FRAME src=${f.getAttribute('src')} now=${doc?.location?.pathname ?? 'unreachable'} -->`);
    if (doc?.documentElement) parts.push(cleanHtml(doc));
  }
  const name = `neotwitter-snapshot-${stamp}.html`;
  downloadText(name, parts.join('\n\n'));
  return name;
}

declare function cloneInto<T>(obj: T, target: object): T;

/**
 * Triggers a download of `text`. A blob URL made in the content script belongs to the
 * extension, and Firefox won't let the page's link load it, so the blob is made in the
 * page's own context (falls back to a data: URL).
 */
export function downloadText(name: string, text: string): void {
  let url: string;
  let revoke = () => {};
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const page = (window as any).wrappedJSObject;
    const blob = new page.Blob(cloneInto([text], page), cloneInto({ type: 'text/html' }, page));
    url = page.URL.createObjectURL(blob) as string;
    revoke = () => page.URL.revokeObjectURL(url);
  } catch {
    url = `data:text/html;charset=utf-8,${encodeURIComponent(text)}`;
  }
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(revoke, 60_000);
}
