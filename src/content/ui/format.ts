export function compact(n: number | undefined): string {
  if (!n) return '';
  if (n < 1000) return String(n);
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`;
  if (n < 1_000_000) return `${Math.floor(n / 1000)}K`;
  if (n < 10_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  return `${Math.floor(n / 1_000_000)}M`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function relTime(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h`;
  const d = new Date(ts);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return sameYear ? `${MONTHS[d.getMonth()]} ${d.getDate()}` : `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

export function fullTime(ts: number): string {
  return new Date(ts).toLocaleString();
}

/** pbs.twimg.com photo URL at a given size (thumb, small, medium, large, orig). */
export function photoUrl(url: string, name: 'thumb' | 'small' | 'medium' | 'large' | 'orig'): string {
  const m = /^(https:\/\/pbs\.twimg\.com\/[^?]+)\.(jpg|jpeg|png|webp|gif)$/i.exec(url);
  if (!m) return url;
  const format = m[2].toLowerCase() === 'jpeg' ? 'jpg' : m[2].toLowerCase();
  return `${m[1]}?format=${format}&name=${name}`;
}

export function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}
