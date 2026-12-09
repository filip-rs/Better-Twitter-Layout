/** Follows X's display theme (light / dim / lights out) by sampling the page background. */

export type ThemeName = 'light' | 'dim' | 'dark';

export const THEMES: Record<ThemeName, Record<string, string>> = {
  light: {
    '--bg': '#ffffff',
    '--bg-elev': '#ffffff',
    '--bg-hover': '#f7f9f9',
    '--bg-soft': '#eff3f4',
    '--border': '#eff3f4',
    '--border-strong': '#cfd9de',
    '--text': '#0f1419',
    '--text-2': '#536471',
    '--accent': '#1d9bf0',
    '--like': '#f91880',
    '--repost': '#00ba7c',
    '--backdrop': 'rgba(0,0,0,0.4)',
    '--shadow': '0 1px 3px rgba(0,0,0,0.08)',
  },
  dim: {
    '--bg': '#15202b',
    '--bg-elev': '#192734',
    '--bg-hover': '#1e2c3a',
    '--bg-soft': '#22303c',
    '--border': '#38444d',
    '--border-strong': '#425364',
    '--text': '#f7f9f9',
    '--text-2': '#8b98a5',
    '--accent': '#1d9bf0',
    '--like': '#f91880',
    '--repost': '#00ba7c',
    '--backdrop': 'rgba(91,112,131,0.4)',
    '--shadow': 'none',
  },
  dark: {
    '--bg': '#000000',
    '--bg-elev': '#0b0b0c',
    '--bg-hover': '#16181c',
    '--bg-soft': '#16181c',
    '--border': '#2f3336',
    '--border-strong': '#3e4144',
    '--text': '#e7e9ea',
    '--text-2': '#71767b',
    '--accent': '#1d9bf0',
    '--like': '#f91880',
    '--repost': '#00ba7c',
    '--backdrop': 'rgba(91,112,131,0.4)',
    '--shadow': 'none',
  },
};

function parseColor(css: string): [number, number, number] | null {
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(css);
  if (!m) return null;
  if (m[4] !== undefined && Number(m[4]) === 0) return null; // transparent
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

export function detectTheme(): ThemeName {
  const rgb =
    (document.body && parseColor(getComputedStyle(document.body).backgroundColor)) ||
    parseColor(getComputedStyle(document.documentElement).backgroundColor);
  if (!rgb) return 'light';
  const [r, g, b] = rgb;
  if (r + g + b > 600) return 'light';
  if (r < 8 && g < 8 && b < 8) return 'dark';
  return 'dim';
}

export function applyTheme(host: HTMLElement, name: ThemeName): void {
  for (const [k, v] of Object.entries(THEMES[name])) host.style.setProperty(k, v);
  host.dataset.theme = name;
}
