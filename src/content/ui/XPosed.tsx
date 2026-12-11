/** X-Posed's verdict on our cards: flag + device + location warning, and hide / highlight. */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { XpVerdict } from '../xposed/bridge';
import { useUi } from './context';

/** The X-Posed verdict for a post; re-renders only when that post's verdict changes. */
export function useXpVerdict(postId: string): XpVerdict | undefined {
  const ui = useUi();
  const [, force] = useState(0);
  useEffect(() => ui.xposed.subscribePost(postId, () => force((x) => x + 1)), [postId]);
  return ui.xposed.verdict(postId);
}

/** "Apple" / "Android" / "Web" from X's "App Store (United States)"-style source. */
function deviceKind(device: string): string {
  if (/app store|ios|iphone|ipad|mac/i.test(device)) return 'Apple';
  if (/android|play store|google play/i.test(device)) return 'Android';
  if (/web/i.test(device)) return 'Web';
  return device.split(/[ (]/)[0] || 'Device';
}

export function XpBadge({ postId }: { postId: string }) {
  const ui = useUi();
  const v = useXpVerdict(postId);
  const ref = useRef<HTMLButtonElement>(null);
  if (!v || (!v.country && !v.device)) return null;
  const title = [v.country && `Based in: ${v.country}`, v.device && `Connected via: ${v.device}`, v.vpn].filter(Boolean).join('\n');
  return (
    <button
      ref={ref}
      class="xp-badge"
      title={`${title}\n(X-Posed — click for details)`}
      onClick={(e) => {
        e.stopPropagation();
        const r = ref.current?.getBoundingClientRect();
        if (r && !ui.xposed.openDetails(postId, r)) ui.toast("X-Posed's details aren't available for this post right now");
      }}
    >
      {v.flagSrc ? <img src={v.flagSrc} alt={v.country ?? ''} referrerPolicy="no-referrer" /> : v.country ? <span>🌍</span> : null}
      {v.device && <span class="xp-device">{deviceKind(v.device)}</span>}
      {v.vpn && <span class="xp-vpn">!</span>}
    </button>
  );
}
