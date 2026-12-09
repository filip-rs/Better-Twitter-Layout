/** Decides when the grid overlay is shown: on /home, and kept while X modals are open over it. */
import { onRoute } from './bridge';
import { SEL } from './selectors';

/** Routes X opens as modals on top of the current page. */
const MODAL_RE =
  /^\/(compose\/|i\/flow\/|i\/display|i\/keyboard_shortcuts|i\/report|i\/verified-choose|settings\/profile$|[^/]+\/status\/\d+\/(photo|video|analytics|quotes|retweets|likes)\b)/;

export function isHome(path: string): boolean {
  return path.split('?')[0] === '/home';
}

export function isModalRoute(path: string): boolean {
  return MODAL_RE.test(path.split('?')[0]);
}

export function watchGridRoute(onChange: (on: boolean) => void): void {
  let on = isHome(location.pathname);
  let timer: ReturnType<typeof setTimeout> | null = null;
  const set = (v: boolean) => {
    if (v === on) return;
    on = v;
    onChange(v);
  };
  onChange(on);
  onRoute((path) => {
    if (timer) clearTimeout(timer);
    if (isHome(path)) return set(true);
    if (isModalRoute(path)) return;
    timer = setTimeout(() => {
      if (location.pathname + location.search !== path) return;
      if (document.querySelector(SEL.modal)) return; // some other modal: keep the grid behind it
      set(false);
    }, 150);
  });
}
