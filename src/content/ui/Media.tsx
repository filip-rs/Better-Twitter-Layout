import { useEffect, useRef } from 'preact/hooks';
import type { Media } from '../timeline/model';
import { clamp, photoUrl } from './format';
import { IconPlay } from './icons';
import { useUi } from './context';

/** Best mp4 for an inline player: highest bitrate up to ~2.5 Mbps (720p), else the smallest. */
function pickVariant(m: Media): string | null {
  const v = m.variants ?? [];
  if (!v.length) return null;
  return (v.find((x) => x.bitrate <= 2_600_000 && x.bitrate > 0) ?? v[v.length - 1]).url;
}

function duration(ms?: number): string | null {
  if (!ms) return null;
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Looping muted GIF that only plays while on screen. */
function Gif({ m }: { m: Media }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      if (e.isIntersecting) void el.play().catch(() => {});
      else el.pause();
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  const src = pickVariant(m);
  return (
    <>
      <video ref={ref} src={src ?? undefined} poster={photoUrl(m.url, 'small')} muted loop playsInline preload="none" />
      <span class="gif-tag">GIF</span>
    </>
  );
}

function Cell({ m, size, onOpen, onPlayExternally }: { m: Media; size: 'small' | 'medium'; onOpen: () => void; onPlayExternally: () => void }) {
  if (m.kind === 'photo') {
    return (
      <img
        src={photoUrl(m.url, size)}
        alt={m.alt ?? ''}
        title={m.alt}
        loading="lazy"
        decoding="async"
        onClick={(e) => {
          e.stopPropagation();
          onOpen();
        }}
      />
    );
  }
  if (m.kind === 'gif') return <Gif m={m} />;
  const src = pickVariant(m);
  if (!src) {
    // HLS-only video: let X's own player handle it in the inline thread.
    return (
      <>
        <img src={photoUrl(m.url, size)} alt={m.alt ?? ''} loading="lazy" />
        <button
          class="hls"
          title="Play in thread"
          onClick={(e) => {
            e.stopPropagation();
            onPlayExternally();
          }}
        >
          <span>
            <IconPlay size={26} />
          </span>
        </button>
      </>
    );
  }
  const dur = duration(m.durationMs);
  return (
    <>
      <video src={src} poster={photoUrl(m.url, size)} controls playsInline preload="none" />
      {dur && <span class="dur">{dur}</span>}
    </>
  );
}

export function MediaGrid({ media, onPlayExternally }: { media: Media[]; onPlayExternally: () => void }) {
  const ui = useUi();
  if (!media.length) return null;
  const open = (i: number) => {
    const photos = media.filter((m) => m.kind === 'photo');
    ui.openLightbox(photos, Math.max(0, photos.indexOf(media[i])));
  };
  if (media.length === 1) {
    const m = media[0];
    const ratio = clamp(m.width / m.height, 0.8, 2.4);
    return (
      <div class="media one" style={{ aspectRatio: String(ratio) }} onClick={(e) => e.stopPropagation()}>
        <Cell m={m} size="medium" onOpen={() => open(0)} onPlayExternally={onPlayExternally} />
      </div>
    );
  }
  return (
    <div class={`media multi n${media.length}`} onClick={(e) => e.stopPropagation()}>
      {media.slice(0, 4).map((m, i) => (
        <div class="cell" key={m.url}>
          <Cell m={m} size="small" onOpen={() => open(i)} onPlayExternally={onPlayExternally} />
        </div>
      ))}
    </div>
  );
}
