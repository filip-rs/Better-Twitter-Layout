/**
 * Like / repost / bookmark from grid cards, performed by X's own UI.
 *
 * A hidden x.com iframe (created on first use) opens the post, and we click X's real button
 * in it from here: the frame is same-origin, so nothing has to run inside it. X's own code
 * then sends the request with valid headers. The card updates optimistically; on failure
 * it reverts.
 */
import { FRAME_ATTR, FRAME_SANDBOX, WORKER_NAME, waitFor, type ActionKind } from '../../shared/frames';
import { log } from '../log';
import { engagementButton, findPost, isPressed, repostMenuItem } from '../xdom';

const JOB_TIMEOUT = 30_000;
const IDLE_TEARDOWN = 3 * 60_000;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timed out')), ms);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      (e) => {
        clearTimeout(t);
        reject(e);
      },
    );
  });
}

/** A full pointer + mouse press on `el` (for widgets that ignore a bare click()). */
function press(el: HTMLElement) {
  const win = el.ownerDocument.defaultView ?? window;
  const r = el.getBoundingClientRect();
  const at = { bubbles: true, cancelable: true, composed: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
  el.dispatchEvent(new win.PointerEvent('pointerdown', { ...at, pointerType: 'mouse', isPrimary: true, buttons: 1 }));
  el.dispatchEvent(new win.MouseEvent('mousedown', { ...at, buttons: 1 }));
  el.dispatchEvent(new win.PointerEvent('pointerup', { ...at, pointerType: 'mouse', isPrimary: true }));
  el.dispatchEvent(new win.MouseEvent('mouseup', at));
}

export class ActionWorker {
  private frame: HTMLIFrameElement | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private busy = 0;

  /** Sets post `id`'s like/repost/bookmark to `value`. Jobs run one at a time. */
  run(kind: ActionKind, id: string, value: boolean): Promise<void> {
    this.busy++;
    const job = this.chain.then(() => withTimeout(this.perform(kind, id, value), JOB_TIMEOUT));
    this.chain = job.catch(() => {});
    return job.then(
      () => {
        log('worker', `${kind}=${value} ${id}: ok`);
      },
      (err: Error) => {
        log('worker', `${kind}=${value} ${id}: ${err.message}`);
        throw err;
      },
    ).finally(() => {
      this.busy--;
      this.scheduleTeardown();
    });
  }

  private async perform(kind: ActionKind, id: string, value: boolean): Promise<void> {
    const doc = await this.open(id);
    const article = await waitFor(() => findPost(doc(), id), 15_000).catch(() => {
      throw new Error('post not found in X page');
    });
    const btn = await waitFor(() => engagementButton(article, kind), 5000).catch(() => {
      throw new Error(`${kind} button not found`);
    });
    const before = isPressed(btn);
    if (before === value) return; // already in that state
    const label = btn.getAttribute('aria-label');
    btn.click();
    if (kind === 'retweet') {
      // Repost opens a small menu: "Repost" / "Undo repost" (old app: retweetConfirm / unretweetConfirm).
      let item = await waitFor(() => repostMenuItem(doc()), 1500).catch(() => null);
      if (!item) {
        press(btn); // some menu triggers open on pointer/mouse down rather than click
        item = await waitFor(() => repostMenuItem(doc()), 3000).catch(() => {
          throw new Error('repost menu not found');
        });
      }
      item.click();
    }
    // Done when X shows the new state (re-query: X may re-render the button).
    await waitFor(() => {
      const now = engagementButton(findPost(doc(), id) ?? article, kind);
      if (!now) return false;
      const pressed = isPressed(now);
      return pressed === null ? now.getAttribute('aria-label') !== label : pressed === value;
    }, 8000).catch(() => {
      throw new Error("X didn't confirm the change");
    });
  }

  /** Points the hidden frame at the post (loading X if needed); returns a live document getter. */
  private async open(id: string): Promise<() => Document> {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    const f = this.ensureFrame(id);
    const onPost = () => {
      try {
        const d = f.contentDocument;
        return d && d.location.href !== 'about:blank' && new RegExp(`/status/${id}(/|$)`).test(d.location.pathname) ? d : null;
      } catch {
        return null;
      }
    };
    if (!onPost()) {
      f.src = `/i/status/${id}`;
      log('worker', `opening ${id}`);
    }
    await waitFor(onPost, 20_000).catch(() => {
      throw new Error("X page didn't load");
    });
    return () => f.contentDocument ?? document;
  }

  private ensureFrame(firstId: string): HTMLIFrameElement {
    if (this.frame?.isConnected) return this.frame;
    const f = document.createElement('iframe');
    f.name = WORKER_NAME;
    f.setAttribute(FRAME_ATTR, 'worker');
    f.src = `/i/status/${firstId}`;
    f.setAttribute('sandbox', FRAME_SANDBOX);
    f.setAttribute('aria-hidden', 'true');
    f.tabIndex = -1;
    // Rendered (so X isn't throttled) but invisible and click-through.
    f.style.cssText = 'position:fixed;left:0;top:0;width:700px;height:900px;border:0;opacity:0;pointer-events:none;z-index:-1;';
    document.body.appendChild(f);
    this.frame = f;
    log('worker', 'booting');
    return f;
  }

  private scheduleTeardown() {
    if (this.idleTimer) clearTimeout(this.idleTimer);
    this.idleTimer = setTimeout(() => {
      if (this.busy) return;
      this.frame?.remove();
      this.frame = null;
    }, IDLE_TEARDOWN);
  }
}
