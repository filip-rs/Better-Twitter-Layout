/**
 * Inline thread: X's real conversation page in an iframe under the card, stripped down
 * (by layout.css + embedMode.ts inside the frame) to the reply box and the replies.
 */
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { FRAME_SANDBOX, THREAD_PREFIX, decodeMsg } from '../../shared/frames';
import { useUi } from './context';
import { IconChevron, IconExternal } from './icons';

const MIN_H = 160;

let frameSeq = 0;

export function ThreadFrame({ postId, reply }: { postId: string; reply: boolean }) {
  const ui = useUi();
  const ref = useRef<HTMLIFrameElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const name = useMemo(() => `${THREAD_PREFIX}:${++frameSeq}${reply ? ':reply' : ''}`, [reply]);
  const [height, setHeight] = useState(360);
  const [loaded, setLoaded] = useState(false);
  const maxH = Math.round(window.innerHeight * 0.85);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      const msg = decodeMsg(e.data);
      if (!msg || !('frame' in msg) || msg.frame !== name) return;
      if (msg.neo === 'thread-height') {
        setHeight(Math.max(MIN_H, msg.h));
        setLoaded(true);
      } else if (msg.neo === 'thread-ready') {
        setLoaded(true);
      } else if (msg.neo === 'thread-navigate') {
        ui.collapse();
        ui.go(msg.path);
      }
    };
    window.addEventListener('message', onMsg);
    // Bring the reply box into view when replying.
    if (reply) setTimeout(() => wrapRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 400);
    return () => window.removeEventListener('message', onMsg);
  }, [name]);

  return (
    <div class="thread" ref={wrapRef} onClick={(e) => e.stopPropagation()}>
      <iframe
        ref={ref}
        name={name}
        src={`/i/status/${postId}`}
        sandbox={FRAME_SANDBOX}
        allow="clipboard-write; fullscreen; autoplay"
        style={{ height: `${Math.min(height, maxH)}px` }}
        title="Replies"
      />
      {!loaded && (
        <div class="thread-loading">
          <span class="spinner" />
        </div>
      )}
      <div class="thread-bar">
        <span>Replies · from X</span>
        <span style={{ display: 'flex', gap: '4px' }}>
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
