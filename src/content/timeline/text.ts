import type { TextPart } from './model';

export interface RawEntities {
  urls?: { url?: string; expanded_url?: string; display_url?: string }[];
  user_mentions?: { screen_name?: string }[];
  hashtags?: { text?: string; tag?: string }[];
  symbols?: { text?: string; tag?: string }[];
  media?: { url?: string }[];
}

const HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  '#39': "'",
  '#x27': "'",
};

export function decodeHtml(s: string): string {
  return s.replace(/&(amp|lt|gt|quot|apos|#39|#x27);/g, (m, e: string) => HTML_ENTITIES[e] ?? m);
}

function lowerSet(values: (string | undefined)[] | undefined): Set<string> | null {
  if (!values) return null;
  return new Set(values.filter((v): v is string => !!v).map((v) => v.toLowerCase()));
}

// URL | @mention | #hashtag | $cashtag. Lookbehinds avoid emails ("a@b.c") and "&#39;".
const TOKEN_RE =
  /(https?:\/\/[^\s]+)|(?<![\w@＠])[@＠](\w{1,15})|(?<![\w&#＃])[#＃]([\p{L}\p{M}\p{N}_]*[\p{L}\p{M}_][\p{L}\p{M}\p{N}_]*)|(?<![\w$])\$([A-Za-z]{1,6}(?:[._][A-Za-z]{1,2})?)(?![\w])/gu;

/**
 * Turns X's post text into display parts.
 *
 * Index-free on purpose: X's entity indices are code-point based and interact badly
 * with HTML escaping, so we only use `displayStart` (always before any escapes: it
 * skips the auto-inserted "@a @b " reply prefix), then remove the media and quote
 * t.co links by value and re-link URLs, mentions and tags by pattern.
 */
export function buildText(
  raw: string,
  opts: { displayStart?: number; entities?: RawEntities; dropUrls?: (string | undefined)[] },
): { parts: TextPart[]; plain: string } {
  const entities = opts.entities ?? {};
  let text = opts.displayStart ? Array.from(raw).slice(opts.displayStart).join('') : raw;

  for (const u of opts.dropUrls ?? []) {
    if (u) text = text.split(u).join('');
  }
  text = decodeHtml(text).replace(/[ \t]+$/gm, '').trim();

  const urlMap = new Map<string, { href: string; display: string }>();
  for (const u of entities.urls ?? []) {
    if (!u.url) continue;
    const href = u.expanded_url || u.url;
    urlMap.set(u.url, { href, display: u.display_url || href.replace(/^https?:\/\/(www\.)?/, '') });
  }
  const mentions = lowerSet(entities.user_mentions?.map((m) => m.screen_name));
  const hashtags = lowerSet(entities.hashtags?.map((h) => h.text ?? h.tag));
  const symbols = lowerSet(entities.symbols?.map((s) => s.text ?? s.tag));

  const parts: TextPart[] = [];
  let plain = '';
  let last = 0;
  const pushText = (s: string) => {
    if (!s) return;
    const prev = parts[parts.length - 1];
    if (prev && prev.t === 'text') prev.text += s;
    else parts.push({ t: 'text', text: s });
    plain += s;
  };

  for (const m of text.matchAll(TOKEN_RE)) {
    const idx = m.index ?? 0;
    const [whole, url, mention, hashtag, cashtag] = m;
    let part: TextPart | null = null;
    let consumed = whole;

    if (url) {
      // Trailing punctuation is rarely part of a link.
      const trimmed = url.replace(/[.,!?;:)\]}'"…]+$/u, '');
      consumed = trimmed;
      const mapped = urlMap.get(trimmed);
      if (mapped) part = { t: 'link', text: mapped.display, href: mapped.href };
      else part = { t: 'link', text: trimmed.replace(/^https?:\/\/(www\.)?/, ''), href: trimmed };
    } else if (mention && (!mentions || mentions.has(mention.toLowerCase()))) {
      part = { t: 'mention', text: whole, handle: mention };
    } else if (hashtag && (!hashtags || hashtags.has(hashtag.toLowerCase()))) {
      part = { t: 'hashtag', text: whole, tag: hashtag };
    } else if (cashtag && (!symbols || symbols.has(cashtag.toLowerCase()))) {
      part = { t: 'cashtag', text: whole, symbol: cashtag };
    }

    if (!part) continue;
    pushText(text.slice(last, idx));
    parts.push(part);
    plain += part.text;
    last = idx + consumed.length;
  }
  pushText(text.slice(last));
  return { parts, plain };
}
