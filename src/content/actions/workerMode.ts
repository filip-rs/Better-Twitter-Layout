/** Runs inside the hidden worker iframe: performs actions by clicking X's real buttons. */
import { decodeMsg, encodeMsg, waitFor, type ActionKind } from '../../shared/frames';
import { navigate } from '../bridge';
import { SEL, byTestId } from '../selectors';

const SPEC: Record<ActionKind, { on: string; off: string; onConfirm?: string; offConfirm?: string }> = {
  like: { on: SEL.action.like, off: SEL.action.unlike },
  retweet: {
    on: SEL.action.retweet,
    off: SEL.action.unretweet,
    onConfirm: SEL.action.retweetConfirm,
    offConfirm: SEL.action.unretweetConfirm,
  },
  bookmark: { on: SEL.action.bookmark, off: SEL.action.removeBookmark },
};

function findPost(id: string): HTMLElement | null {
  const link = `a[href*="/status/${id}"]`;
  for (const a of document.querySelectorAll<HTMLElement>(SEL.focalTweet)) {
    if (a.querySelector(link)) return a;
  }
  // Fallback: any article whose timestamp links to the post.
  for (const a of document.querySelectorAll<HTMLElement>(SEL.tweet)) {
    if (a.querySelector(`${link} time`)) return a;
  }
  return null;
}

async function perform(kind: ActionKind, id: string, value: boolean): Promise<void> {
  if (!new RegExp(`/status/${id}(/|$)`).test(location.pathname)) navigate(`/i/status/${id}`);
  const article = await waitFor(() => findPost(id), 12_000);
  const s = SPEC[kind];
  const isOn = () => !!article.querySelector(byTestId(s.off));
  if (isOn() === value) return;
  const btn = await waitFor(() => article.querySelector<HTMLElement>(byTestId(value ? s.on : s.off)), 4000);
  btn.click();
  const confirm = value ? s.onConfirm : s.offConfirm;
  if (confirm) {
    const c = await waitFor(() => document.querySelector<HTMLElement>(byTestId(confirm)), 4000);
    c.click();
  }
  await waitFor(() => isOn() === value, 6000);
}

export function initWorker(): void {
  const send = (msg: Parameters<typeof encodeMsg>[0]) => window.parent.postMessage(encodeMsg(msg), location.origin);
  let busy: Promise<void> = Promise.resolve();

  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || e.source !== window.parent) return;
    const msg = decodeMsg(e.data);
    if (!msg || msg.neo !== 'worker-action') return;
    busy = busy.then(async () => {
      try {
        await perform(msg.kind, msg.id, msg.value);
        send({ neo: 'worker-result', reqId: msg.reqId, ok: true });
      } catch (err) {
        send({ neo: 'worker-result', reqId: msg.reqId, ok: false, error: (err as Error).message });
      }
    });
  });

  const ready = () => send({ neo: 'worker-ready' });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready, { once: true });
  else ready();
}
