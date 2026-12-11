/** Root of our UI in the top window: sidebar + grid overlay + lightbox + debug panel. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { currentPath, navigate, onRoute } from '../bridge';
import { isHome, isModalRoute, watchGridRoute } from '../route';
import { openDialog } from '../xdom';
import { settings as settingsStore, type Settings } from '../settings';
import { applyTheme, detectTheme } from '../theme';
import type { Media } from '../timeline/model';
import { UiContext, type Expanded, type Ui } from './context';
import { DebugPanel } from './DebugPanel';
import { GridOverlay } from './Grid';
import { Lightbox } from './Lightbox';
import { Nav } from './Nav';

export type Services = Pick<Ui, 'store' | 'driver' | 'seen' | 'tracker' | 'worker' | 'xposed'>;

/** Lets the driver ask "is the user looking at the top of the grid?" */
export const viewState = { atTop: () => false };

const RAIL_W = 72;
const NAV_W = 240;
/** X's per-post shortcuts would act on its hidden timeline: swallow them while the grid is up. */
const X_POST_SHORTCUTS = new Set(['j', 'k', 'l', 'r', 't', 's', 'b', 'u', 'x', 'o', 'm', '.']);

function isEditable(el: Element | null): boolean {
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable;
}

function setRootVars(navW: number, nativeMax: number) {
  let style = document.getElementById('neo-vars') as HTMLStyleElement | null;
  if (!style) {
    style = document.createElement('style');
    style.id = 'neo-vars';
    (document.head ?? document.documentElement).appendChild(style);
  }
  style.textContent = `html[data-neo="top"]{--neo-nav-w:${navW}px;--neo-native-max:${nativeMax}px;}`;
}

export function App({ services, host }: { services: Services; host: HTMLElement }) {
  const [s, setS] = useState<Settings>(settingsStore.value);
  const [gridOn, setGridOn] = useState(isHome(location.pathname));
  const [path, setPath] = useState(currentPath());
  const [winW, setWinW] = useState(window.innerWidth);
  const [drawer, setDrawer] = useState(false);
  const [expanded, setExpanded] = useState<Expanded | null>(null);
  const [lightbox, setLightbox] = useState<{ media: Media[]; index: number } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [debugOpen, setDebugOpen] = useState(false);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const gridOnRef = useRef(gridOn);
  gridOnRef.current = gridOn;

  useEffect(() => settingsStore.subscribe(setS), []);

  useEffect(() => {
    watchGridRoute(setGridOn);
    onRoute((p) => {
      setPath(p);
      setDrawer(false);
    });
    const onResize = () => setWinW(window.innerWidth);
    window.addEventListener('resize', onResize);
    viewState.atTop = () => gridOnRef.current && (scrollerRef.current?.scrollTop ?? 0) < 40;
    // Theme: follow X's background colour.
    const syncTheme = () => applyTheme(host, detectTheme());
    syncTheme();
    const t = setInterval(syncTheme, 3000);
    // X's dialogs (compose, media viewer…) must show above the grid: step behind them while one is open.
    const layer = setInterval(() => {
      const behind = !!openDialog() || isModalRoute(location.pathname);
      const z = behind ? '0' : '1000';
      if (host.style.zIndex !== z) host.style.zIndex = z;
    }, 300);
    return () => {
      window.removeEventListener('resize', onResize);
      clearInterval(t);
      clearInterval(layer);
    };
  }, []);

  const wide = winW >= s.navBreakpoint;
  const rail = !wide || s.navCollapsed;
  const navW = rail ? RAIL_W : NAV_W;

  useLayoutEffect(() => {
    setRootVars(navW, s.nativeMaxWidth);
    host.style.setProperty('--nav-w', `${navW}px`);
  }, [navW, s.nativeMaxWidth]);

  useEffect(() => {
    document.documentElement.dataset.neoGrid = gridOn ? 'on' : 'off';
    services.tracker.active = gridOn;
    if (gridOn) {
      services.driver.readTabs();
      scrollerRef.current?.focus({ preventScroll: true });
    } else {
      setExpanded(null);
    }
  }, [gridOn]);

  const go = useCallback((p: string) => {
    if (isHome(p)) setGridOn(true);
    navigate(p);
  }, []);

  const toast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg((m) => (m === msg ? null : m)), 4000);
  }, []);

  const nonce = useRef(0);
  const ui: Ui = useMemo(
    () => ({
      ...services,
      settings: s,
      expanded,
      expand: (itemKey, postId, reply = false) => {
        services.seen.mark([postId]);
        setExpanded({ itemKey, postId, reply, nonce: ++nonce.current });
      },
      collapse: () => setExpanded(null),
      openLightbox: (media, index) => media.length && setLightbox({ media, index }),
      toast,
      go,
    }),
    [s, expanded],
  );

  const onHome = () => {
    const el = scrollerRef.current;
    if (!gridOn) return go('/home');
    if (el && el.scrollTop > 100) return el.scrollTo({ top: 0, behavior: 'smooth' });
    const key = services.driver.activeFeed;
    if (key && services.store.get(key).pending.length) services.store.reveal(key, s.seenMode !== 'off');
    else services.driver.refresh();
  };

  const onNavigate = (p: string, nativeEl?: () => HTMLElement | null) => {
    const native = nativeEl?.() ?? null;
    if (native) {
      if (isHome(p)) setGridOn(true);
      native.click();
    } else {
      go(p);
    }
  };

  // Keyboard: page keys scroll the grid; X's per-post shortcuts are swallowed while it's up.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey && e.shiftKey && (e.code === 'KeyD' || e.key === 'D' || e.key === 'd')) {
        setDebugOpen((v) => !v);
        e.preventDefault();
        return;
      }
      if (!gridOnRef.current || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = (e.composedPath()[0] as Element) ?? null;
      if (isEditable(target) || openDialog()) return;
      const el = scrollerRef.current;
      if (!el) return;
      const page = el.clientHeight * 0.85;
      const isButton = target instanceof Element && !!target.closest?.('button, a');
      const scroll: Record<string, number> = {
        PageDown: page,
        PageUp: -page,
        ArrowDown: 80,
        ArrowUp: -80,
        Home: -el.scrollHeight,
        End: el.scrollHeight,
      };
      if (e.key === ' ' && !isButton) scroll[' '] = e.shiftKey ? -page : page;
      if (e.key in scroll) {
        e.preventDefault();
        e.stopImmediatePropagation();
        el.scrollBy({ top: scroll[e.key], behavior: Math.abs(scroll[e.key]) > 100 ? 'smooth' : 'auto' });
        return;
      }
      if (X_POST_SHORTCUTS.has(e.key) || e.key === 'Enter') e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  return (
    <UiContext.Provider value={ui}>
      <Nav
        rail={rail}
        drawer={drawer}
        setDrawer={setDrawer}
        wide={wide}
        toggleCollapsed={() => void settingsStore.update({ navCollapsed: !s.navCollapsed })}
        path={path}
        onNavigate={onNavigate}
        onHome={onHome}
        debug={s.debug}
        toggleDebug={() => setDebugOpen((v) => !v)}
      />
      <GridOverlay visible={gridOn} scrollerRef={scrollerRef} onShowNative={() => setGridOn(false)} onToggleDebug={() => setDebugOpen((v) => !v)} />
      {lightbox && <Lightbox media={lightbox.media} index={lightbox.index} onClose={() => setLightbox(null)} />}
      {toastMsg && <div class="toast">{toastMsg}</div>}
      {debugOpen && <DebugPanel onClose={() => setDebugOpen(false)} />}
    </UiContext.Provider>
  );
}
