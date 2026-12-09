/**
 * Runs inside an inline-thread iframe (x.com/i/status/<id> under a grid card).
 * layout.css strips the page down to X's reply composer + replies; this script:
 *  - reports the content height so the parent can size the iframe,
 *  - hands navigation to other pages (profiles, hashtags…) back to the top window,
 *  - focuses the reply box when the user clicked "reply",
 *  - hides X's sticky page header.
 */
import { encodeMsg, waitFor } from '../../shared/frames';
import { onRoute } from '../bridge';
import { SEL } from '../selectors';

/** Routes that may stay inside the inline frame: other posts of the thread, and modals. */
const STAY_RE = /^\/([^/]+\/status\/\d+|i\/status\/\d+|i\/web\/status\/\d+|compose\/|i\/flow\/|intent\/)/;

function contentHeight(): number {
  const col = document.querySelector<HTMLElement>(SEL.primaryColumn);
  if (!col) return 0;
  const region = col.querySelector<HTMLElement>('section') ?? col;
  return Math.ceil(region.getBoundingClientRect().bottom + window.scrollY);
}

function hideStickyHeader() {
  const back = document.querySelector<HTMLElement>(SEL.backButton);
  let el: HTMLElement | null = back;
  for (let i = 0; el && i < 10; i++, el = el.parentElement) {
    if (getComputedStyle(el).position === 'sticky') {
      el.style.setProperty('display', 'none', 'important');
      return;
    }
  }
}

export function initEmbed(): void {
  const frame = window.name;
  const wantsReply = frame.endsWith(':reply');
  const send = (msg: Parameters<typeof encodeMsg>[0]) => window.parent.postMessage(encodeMsg(msg), location.origin);

  onRoute((path) => {
    if (STAY_RE.test(path)) return;
    send({ neo: 'thread-navigate', frame, path });
    history.back();
  });

  let lastH = 0;
  const tick = () => {
    hideStickyHeader();
    const h = contentHeight();
    if (h > 0 && Math.abs(h - lastH) > 2) {
      lastH = h;
      send({ neo: 'thread-height', frame, h });
    }
  };
  setInterval(tick, 400);

  const start = () => {
    send({ neo: 'thread-ready', frame });
    // If X renders the reply box *inside* the focal post, keep the focal post visible.
    void waitFor(() => document.querySelector(SEL.replyComposer), 15_000)
      .then((composer) => {
        const focal = document.querySelector(SEL.focalTweet);
        if (focal && focal.contains(composer)) document.documentElement.dataset.neoKeepFocal = '1';
        if (wantsReply) {
          (composer as HTMLElement).focus();
          (composer as HTMLElement).click();
        }
      })
      .catch(() => {
        // No reply box (replies restricted, logged out…): show the post itself instead.
        document.documentElement.dataset.neoKeepFocal = '1';
      });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}
