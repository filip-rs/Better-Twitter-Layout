import { useEffect, useState } from 'preact/hooks';
import type { Media } from '../timeline/model';
import { photoUrl } from './format';
import { IconChevron, IconClose } from './icons';

export function Lightbox({ media, index, onClose }: { media: Media[]; index: number; onClose: () => void }) {
  const [i, setI] = useState(index);
  const m = media[i];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') setI((x) => Math.max(0, x - 1));
      else if (e.key === 'ArrowRight') setI((x) => Math.min(media.length - 1, x + 1));
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [media.length]);

  if (!m) return null;
  return (
    <div class="lightbox" onClick={onClose}>
      <img src={photoUrl(m.url, 'large')} alt={m.alt ?? ''} onClick={(e) => e.stopPropagation()} />
      <button class="lb-btn lb-close" title="Close (Esc)" onClick={onClose}>
        <IconClose size={22} />
      </button>
      {i > 0 && (
        <button class="lb-btn lb-prev" onClick={(e) => (e.stopPropagation(), setI(i - 1))}>
          <span style={{ transform: 'rotate(90deg)', display: 'flex' }}>
            <IconChevron size={24} />
          </span>
        </button>
      )}
      {i < media.length - 1 && (
        <button class="lb-btn lb-next" onClick={(e) => (e.stopPropagation(), setI(i + 1))}>
          <span style={{ transform: 'rotate(-90deg)', display: 'flex' }}>
            <IconChevron size={24} />
          </span>
        </button>
      )}
      {m.alt && <div class="lb-alt">{m.alt}</div>}
    </div>
  );
}
