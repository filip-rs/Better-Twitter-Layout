import { DEFAULT_SETTINGS, normalizeSettings, type Settings } from '../content/settings';

const form = document.getElementById('form') as HTMLFormElement;
const status = document.getElementById('status')!;

function flash(msg: string) {
  status.textContent = msg;
  setTimeout(() => (status.textContent = ''), 1500);
}

async function load() {
  const { settings } = await browser.storage.local.get('settings');
  const s = normalizeSettings(settings);
  for (const [key, value] of Object.entries(s)) {
    const el = form.elements.namedItem(key) as HTMLInputElement | HTMLSelectElement | null;
    if (!el) continue;
    if (el instanceof HTMLInputElement && el.type === 'checkbox') el.checked = !!value;
    else el.value = String(value);
  }
}

async function save() {
  const { settings: current } = await browser.storage.local.get('settings');
  const next: Record<string, unknown> = { ...DEFAULT_SETTINGS, ...(current as Partial<Settings>) };
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    const el = form.elements.namedItem(key) as HTMLInputElement | HTMLSelectElement | null;
    if (!el) continue;
    next[key] = el instanceof HTMLInputElement && el.type === 'checkbox' ? el.checked : el instanceof HTMLInputElement && el.type === 'number' ? Number(el.value) : el.value;
  }
  await browser.storage.local.set({ settings: normalizeSettings(next) });
  flash('Saved');
}

form.addEventListener('change', () => void save());
document.getElementById('clearSeen')!.addEventListener('click', async () => {
  const all = await browser.storage.local.get(null);
  await browser.storage.local.remove(Object.keys(all).filter((k) => k.startsWith('seen:')));
  flash('Seen history cleared (reload X to apply)');
});
void load();
