/**
 * Inline thread: X's real conversation page in an iframe under the card, stripped down
 * to the reply box and the replies by embed/controller.ts (driven from this window).
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { FRAME_SANDBOX, THREAD_PREFIX } from '../../shared/frames';
import { attachEmbed } from '../embed/controller';
import { useUi } from './context';
import { saveSnapshot } from './domReport';
import { copyReport } from './report';
import { IconChevron, IconExternal } from './icons';

const MIN_H = 160;

let frameSeq = 0;

export function ThreadFrame({ postId, reply }: { postId: string; reply: boolean }) {
  const ui = useUi();
  const ref = useRef<HTMLIFrameElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const name = useMemo(() => `${THREAD_PREFIX}:${++frameSeq}${reply ? ':reply' : ''}`, [reply]);
  const [height, setHeight] = useState(360);
  const [ready, setReady] = useState(false);
  const maxH = Math.round(window.innerHeight * 0.85);

  useEffect(() => {
    const iframe = ref.current;
    if (!iframe) return;
    const detach = attachEmbed(iframe, {
      postId,
      reply,
      onHeight: (h) => setHeight(Math.max(MIN_H, h)),
      onReady: () => setReady(true),
      onNavigate: (path) => {
        ui.collapse();
        ui.go(path);
      },
    });
    // Bring the reply box into view when replying.
    if (reply) setTimeout(() => wrapRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 400);
    return detach;
  }, [name]);

  return (
    <div class="thread" ref={wrapRef} onClick={(e) => e.stopPropagation()}>
      <iframe
        ref={ref}
        name={name}
        data-neo-frame="thread"
        src={`/i/status/${postId}`}
        sandbox={FRAME_SANDBOX}
        allow="clipboard-write; fullscreen; autoplay"
        style={{ height: `${Math.min(height, maxH)}px`, visibility: ready ? 'visible' : 'hidden' }}
        title="Replies"
      />
      {!ready && (
        <div class="thread-loading">
          <span class="spinner" />
        </div>
      )}
      <div class="thread-bar">
        <span>Replies · from X</span>
        <span style={{ display: 'flex', gap: '4px' }}>
          <button
            onClick={() => void copyReport(ui).then((ok) => ui.toast(ok ? 'Debug report copied: paste it to Claude' : "Couldn't copy: use the debug panel"))}
            title="Copy a debug report about this panel"
          >
            Report
          </button>
          <button onClick={() => ui.toast(`Saved ${saveSnapshot()} to Downloads`)} title="Save this page's structure as a file">
            Snapshot
          </button>
          <button onClick={() => ui.go(`/i/status/${postId}`)} title="Open the full post page">
            <IconExternal size={15} /> Open
          </button>
          <button onClick={() => ui.collapse()} title="Hide replies">
            <IconChevron size={15} up /> Hide
          </button>
        </span>
      </div>
    </div>
  );
}
