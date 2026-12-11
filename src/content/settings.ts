/** User settings (storage.local "settings"), shared by content scripts and the options page. */

export type SeenMode = 'collapse' | 'dim' | 'off';

export interface Settings {
  /** Max grid columns. */
  maxColumns: number;
  /** Columns are added only while each can be at least this wide (px). */
  minColumnWidth: number;
  /** Columns never get wider than this (px); the grid centers instead. */
  maxColumnWidth: number;
  /** Max width of X's own pages (profile, notifications, …) (px). */
  nativeMaxWidth: number;
  /** Window width (px) from which the sidebar is pinned open. Below: icon rail + hamburger. */
  navBreakpoint: number;
  /** User collapsed the sidebar to a rail even on wide windows. */
  navCollapsed: boolean;
  seenMode: SeenMode;
  persistSeen: boolean;
  /** Hand grid posts to the X-Posed extension (flags, devices, its hide/highlight rules) when it's installed. */
  xposed: boolean;
  debug: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  maxColumns: 3,
  minColumnWidth: 420,
  maxColumnWidth: 680,
  nativeMaxWidth: 960,
  navBreakpoint: 1400,
  navCollapsed: false,
  seenMode: 'collapse',
  persistSeen: true,
  xposed: true,
  debug: false,
};

export function normalizeSettings(raw: unknown): Settings {
  const s = { ...DEFAULT_SETTINGS, ...((raw as Partial<Settings>) ?? {}) };
  const clamp = (n: unknown, lo: number, hi: number, d: number) => {
    const v = Number(n);
    return Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v))) : d;
  };
  s.maxColumns = clamp(s.maxColumns, 1, 6, DEFAULT_SETTINGS.maxColumns);
  s.minColumnWidth = clamp(s.minColumnWidth, 280, 900, DEFAULT_SETTINGS.minColumnWidth);
  s.maxColumnWidth = clamp(s.maxColumnWidth, s.minColumnWidth, 1400, DEFAULT_SETTINGS.maxColumnWidth);
  s.nativeMaxWidth = clamp(s.nativeMaxWidth, 600, 2400, DEFAULT_SETTINGS.nativeMaxWidth);
  s.navBreakpoint = clamp(s.navBreakpoint, 600, 4000, DEFAULT_SETTINGS.navBreakpoint);
  if (!['collapse', 'dim', 'off'].includes(s.seenMode)) s.seenMode = DEFAULT_SETTINGS.seenMode;
  s.navCollapsed = !!s.navCollapsed;
  s.persistSeen = !!s.persistSeen;
  s.xposed = s.xposed !== false;
  s.debug = !!s.debug;
  return s;
}

type Listener = (s: Settings) => void;

class SettingsStore {
  value: Settings = DEFAULT_SETTINGS;
  private listeners = new Set<Listener>();

  async load(): Promise<Settings> {
    try {
      const { settings } = await browser.storage.local.get('settings');
      this.value = normalizeSettings(settings);
    } catch {
      this.value = DEFAULT_SETTINGS;
    }
    browser.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.settings) return;
      this.value = normalizeSettings(changes.settings.newValue);
      for (const fn of this.listeners) fn(this.value);
    });
    return this.value;
  }

  async update(patch: Partial<Settings>): Promise<void> {
    this.value = normalizeSettings({ ...this.value, ...patch });
    for (const fn of this.listeners) fn(this.value);
    await browser.storage.local.set({ settings: this.value });
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
}

export const settings = new SettingsStore();
