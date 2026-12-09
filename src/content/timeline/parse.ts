/**
 * Defensive parser for X's GraphQL "URT" timeline JSON (HomeTimeline, HomeLatestTimeline,
 * ListLatestTweetsTimeline, ...). Unknown shapes are skipped, never thrown.
 */
import type { FeedItem, LinkCard, Media, ParsedTimeline, Poll, Post, UserRef } from './model';
import { buildText, type RawEntities } from './text';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Json = any;

/** Finds the first `instructions` array anywhere in the response (paths differ per endpoint). */
export function findInstructions(root: Json, depth = 0): Json[] | null {
  if (!root || typeof root !== 'object' || depth > 8) return null;
  if (Array.isArray(root.instructions)) return root.instructions;
  for (const key of Object.keys(root)) {
    const v = root[key];
    if (v && typeof v === 'object') {
      const found = findInstructions(v, depth + 1);
      if (found) return found;
    }
  }
  return null;
}

export function snowflakeTime(id: string): number {
  try {
    return Number((BigInt(id) >> 22n) + 1288834974657n);
  } catch {
    return 0;
  }
}

const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};

/** Unwraps TweetWithVisibilityResults & co. Returns null for tombstones/unavailable. */
export function unwrapTweet(result: Json): Json | null {
  let r = result;
  for (let i = 0; i < 3 && r; i++) {
    if (r.__typename === 'TweetWithVisibilityResults' || (r.tweet && !r.legacy)) r = r.tweet;
    else break;
  }
  if (!r || !(r.legacy || r.details) || r.__typename === 'TweetTombstone' || r.__typename === 'TweetUnavailable') return null;
  return r;
}

const first = <T>(...vals: T[]): T | undefined => vals.find((v) => v !== undefined && v !== null);
const nonEmpty = (a: unknown): a is Json[] => Array.isArray(a) && a.length > 0;

/**
 * X's newer post shape (seen from late 2026): `legacy` keeps little more than lang and
 * entities; text and its range moved to `details`, counters to `counts`, the viewer's
 * like/repost flags to `perspective`, and links/mentions/media to top-level lists.
 * This folds both shapes into the old `legacy` layout the rest of the parser reads,
 * preferring old fields when present. (Field names partly from OldTweetDeck PR #567.)
 */
export function mergedLegacy(t: Json): Json {
  const legacy = t.legacy ?? {};
  const details = t.details ?? {};
  const counts = t.counts ?? {};
  const persp = t.perspective ?? {};
  const ents = legacy.entities ?? {};
  const mentions = first<Json>(t.mention_entities, details.mention_entities);
  const cashtags = first<Json>(t.cashtag_attachments, t.cashtag_entities, details.cashtag_entities);
  const replyUser = t.reply_to_user_results?.result;
  return {
    ...legacy,
    full_text: first(legacy.full_text, details.full_text, details.text),
    display_text_range: first(legacy.display_text_range, details.display_text_range),
    created_at: first(legacy.created_at, details.created_at),
    lang: first(legacy.lang, details.lang),
    entities: {
      ...ents,
      urls: nonEmpty(ents.urls) ? ents.urls : first(t.url_entities, details.url_entities),
      user_mentions: nonEmpty(ents.user_mentions)
        ? ents.user_mentions
        : Array.isArray(mentions)
          ? mentions.map((m: Json) => ({ ...m, screen_name: m?.screen_name ?? m?.username }))
          : undefined,
      hashtags: nonEmpty(ents.hashtags) ? ents.hashtags : first(details.hashtag_entities, t.hashtag_entities),
      symbols: nonEmpty(ents.symbols)
        ? ents.symbols
        : Array.isArray(cashtags)
          ? cashtags.map((c: Json) => ({ text: c?.text ?? c?.cashtag ?? c?.tag }))
          : undefined,
    },
    reply_count: first(legacy.reply_count, counts.reply_count),
    retweet_count: first(legacy.retweet_count, counts.retweet_count, counts.repost_count),
    favorite_count: first(legacy.favorite_count, counts.favorite_count, counts.like_count),
    quote_count: first(legacy.quote_count, counts.quote_count),
    bookmark_count: first(legacy.bookmark_count, counts.bookmark_count),
    favorited: first(legacy.favorited, persp.favorited, persp.liked),
    retweeted: first(legacy.retweeted, persp.retweeted, persp.reposted),
    bookmarked: first(legacy.bookmarked, persp.bookmarked),
    in_reply_to_status_id_str: first(legacy.in_reply_to_status_id_str, t.reply_to_results?.rest_id, t.reply_to_results?.result?.rest_id),
    in_reply_to_screen_name: first(legacy.in_reply_to_screen_name, replyUser?.core?.screen_name, replyUser?.legacy?.screen_name),
  };
}

/** The reposted original, in either shape. */
export function repostedResult(t: Json): Json | undefined {
  return first(
    t.legacy?.retweeted_status_result?.result,
    t.retweeted_status_result?.result,
    t.retweeted_status_results?.result,
    t.legacy?.retweeted_status_results?.result,
  );
}

export function parseUser(result: Json): UserRef | null {
  const u = result?.__typename === 'UserUnavailable' ? null : result;
  if (!u) return null;
  const legacy = u.legacy ?? {};
  const core = u.core ?? {};
  const handle: string | undefined = core.screen_name ?? legacy.screen_name;
  if (!handle) return null;
  const avatarRaw: string = u.avatar?.image_url ?? legacy.profile_image_url_https ?? '';
  const vType: string | undefined = u.verification?.verified_type ?? legacy.verified_type;
  let verified: UserRef['verified'] = 'none';
  if (vType === 'Business') verified = 'business';
  else if (vType === 'Government') verified = 'government';
  else if (u.is_blue_verified || u.verification?.verified || legacy.verified) verified = 'blue';
  return {
    id: String(u.rest_id ?? legacy.id_str ?? ''),
    name: core.name ?? legacy.name ?? handle,
    handle,
    avatar: avatarRaw.replace('_normal.', '_bigger.'),
    verified,
    protected: !!(u.privacy?.protected ?? legacy.protected),
  };
}

function parseMedia(legacy: Json): Media[] {
  return parseMediaEntities(legacy.extended_entities?.media ?? legacy.entities?.media ?? []);
}

/** Old-style media entities: `type` photo/video/animated_gif, `media_url_https`, `video_info`. */
function parseMediaEntities(list: Json[]): Media[] {
  const out: Media[] = [];
  for (const m of list) {
    const width = num(m.original_info?.width) || num(m.sizes?.large?.w) || 1;
    const height = num(m.original_info?.height) || num(m.sizes?.large?.h) || 1;
    const url: string = m.media_url_https ?? m.media_url ?? '';
    if (!url) continue;
    if (m.type === 'photo') {
      out.push({ kind: 'photo', url, width, height, alt: m.ext_alt_text || undefined });
    } else if (m.type === 'video' || m.type === 'animated_gif') {
      const variants = ((m.video_info?.variants ?? []) as Json[])
        .filter((v) => v.content_type === 'video/mp4' && v.url)
        .map((v) => ({ url: String(v.url), bitrate: num(v.bitrate) }))
        .sort((a, b) => b.bitrate - a.bitrate);
      out.push({
        kind: m.type === 'video' ? 'video' : 'gif',
        url,
        width,
        height,
        alt: m.ext_alt_text || undefined,
        variants,
        durationMs: num(m.video_info?.duration_millis) || undefined,
      });
    }
  }
  return out;
}

/** Media in the newer shape: `media_entities2[]`, each with an ApiImage/ApiVideo/ApiGif `media_info`. */
function parseNewMedia(t: Json): Media[] {
  const list = first<Json>(t.media_entities2, t.media_entities, t.details?.media_entities);
  if (!Array.isArray(list)) return [];
  const out: Media[] = [];
  for (const m of list) {
    if (!m?.media_info && !m?.media_results && ['photo', 'video', 'animated_gif'].includes(m?.type)) {
      out.push(...parseMediaEntities([m])); // the old entity layout inside the new list
      continue;
    }
    const info = m?.media_results?.result?.media_info ?? m?.media_info ?? m;
    if (!info) continue;
    const type = String(info.type ?? m.type ?? info.__typename ?? '').toLowerCase();
    const preview = info.preview_image ?? info;
    const url: string = first(preview.original_img_url, info.original_img_url, info.media_url_https, info.media_url) ?? '';
    if (!url) continue;
    let width = num(first(preview.original_img_width, info.original_img_width, info.original_info?.width, info.width));
    let height = num(first(preview.original_img_height, info.original_img_height, info.original_info?.height, info.height));
    const ar = info.aspect_ratio ?? info.video_info?.aspect_ratio;
    if (!(width && height) && ar) {
      width = num(Array.isArray(ar) ? ar[0] : ar.numerator);
      height = num(Array.isArray(ar) ? ar[1] : ar.denominator);
    }
    const alt: string | undefined = first(info.alt_text, m.alt_text, info.ext_alt_text) || undefined;
    const isVideo = type.includes('video');
    const isGif = type.includes('gif');
    if (!isVideo && !isGif) {
      out.push({ kind: 'photo', url, width: width || 1, height: height || 1, alt });
      continue;
    }
    const variants = ((first(info.variants, info.video_info?.variants) ?? []) as Json[])
      .filter((v) => (v.content_type ?? v.contentType) === 'video/mp4' && v.url)
      .map((v) => ({ url: String(v.url), bitrate: num(first(v.bit_rate, v.bitrate)) }))
      .sort((a, b) => b.bitrate - a.bitrate);
    out.push({
      kind: isVideo ? 'video' : 'gif',
      url,
      width: width || 1,
      height: height || 1,
      alt,
      variants,
      durationMs: num(first(info.duration_millis, info.video_info?.duration_millis)) || undefined,
    });
  }
  return out;
}

function bindingMap(card: Json): Map<string, Json> {
  const map = new Map<string, Json>();
  const values = card?.legacy?.binding_values ?? card?.binding_values;
  if (Array.isArray(values)) {
    for (const b of values) if (b?.key) map.set(b.key, b.value);
  } else if (values && typeof values === 'object') {
    for (const [k, v] of Object.entries(values)) map.set(k, v);
  }
  return map;
}

function parseCard(card: Json): { card?: LinkCard; poll?: Poll } {
  if (!card) return {};
  const name: string = card.legacy?.name ?? card.name ?? '';
  const b = bindingMap(card);
  const str = (k: string): string | undefined => b.get(k)?.string_value ?? undefined;

  if (/^poll\dchoice/.test(name)) {
    const choices: Poll['choices'] = [];
    for (let i = 1; i <= 4; i++) {
      const label = str(`choice${i}_label`);
      if (label) choices.push({ label, count: num(str(`choice${i}_count`)) });
    }
    const end = str('end_datetime_utc');
    return {
      poll: {
        choices,
        endsAt: end ? Date.parse(end) || undefined : undefined,
        final: !!b.get('counts_are_final')?.boolean_value,
      },
    };
  }

  if (name.startsWith('summary') || name === 'player' || name.includes('link')) {
    const imgKeys = [
      'summary_photo_image_large',
      'thumbnail_image_large',
      'photo_image_full_size_large',
      'player_image_large',
      'summary_photo_image',
      'thumbnail_image',
      'player_image',
    ];
    let image: LinkCard['image'];
    for (const k of imgKeys) {
      const iv = b.get(k)?.image_value;
      if (iv?.url) {
        image = { url: iv.url, width: num(iv.width) || 1, height: num(iv.height) || 1 };
        break;
      }
    }
    const url = str('card_url') ?? card.legacy?.url ?? card.url;
    if (!url) return {};
    return {
      card: {
        url,
        title: str('title'),
        description: str('description'),
        domain: str('vanity_url') ?? str('domain'),
        image,
        large: name === 'summary_large_image' || name === 'player',
      },
    };
  }
  return {};
}

/** Removes whitespace left at the end after dropping trailing links. */
function trimTail(parts: Post['text']) {
  for (let last = parts[parts.length - 1]; last && last.t === 'text'; last = parts[parts.length - 1]) {
    const trimmed = last.text.replace(/\s+$/, '');
    if (trimmed) {
      parts[parts.length - 1] = { ...last, text: trimmed };
      return;
    }
    parts.pop();
  }
}

/** Parses one Tweet result (already unwrapped or not). `depth` limits quote nesting. */
export function parsePost(result: Json, depth = 0): Post | null {
  const t = unwrapTweet(result);
  if (!t) return null;
  const legacy = mergedLegacy(t);
  const author = parseUser(t.core?.user_results?.result ?? t.core?.user_result?.result);
  if (!author) return null;
  const id = String(t.rest_id ?? legacy.id_str ?? '');
  if (!id) return null;

  const note = t.note_tweet?.note_tweet_results?.result;
  const oldMedia = parseMedia(legacy);
  const media = oldMedia.length ? oldMedia : parseNewMedia(t);
  const quotedPermalink = legacy.quoted_status_permalink;
  const dropUrls = [
    ...((legacy.extended_entities?.media ?? legacy.entities?.media ?? []) as Json[]).map((m) => m.url as string),
    ...(Array.isArray(t.media_entities2) ? (t.media_entities2 as Json[]) : []).map((m) => (m?.url ?? m?.tco_url ?? m?.media_info?.url) as string),
    quotedPermalink?.url,
  ];

  let text;
  if (note?.text) {
    text = buildText(String(note.text), {
      entities: (note.entity_set ?? {}) as RawEntities,
      dropUrls,
    });
  } else {
    const range = legacy.display_text_range;
    text = buildText(String(legacy.full_text ?? ''), {
      displayStart: Array.isArray(range) ? num(range[0]) : 0,
      entities: (legacy.entities ?? {}) as RawEntities,
      dropUrls,
    });
  }
  // Drop the t.co link of a quoted post (its url entity points at the quoted permalink).
  if (quotedPermalink?.expanded) {
    const qp = String(quotedPermalink.expanded).toLowerCase();
    text.parts = text.parts.filter((p) => !(p.t === 'link' && p.href.toLowerCase() === qp));
  }

  let quote: Post['quote'];
  const quotedRaw = first(t.quoted_status_result?.result, t.quoted_tweet_results?.result, t.quoted_status_results?.result);
  if (quotedRaw && depth < 1) {
    quote = parsePost(quotedRaw, depth + 1) ?? {
      tombstone: quotedRaw?.tombstone?.text?.text ?? 'This post is unavailable.',
    };
  }

  // A trailing raw t.co link we couldn't resolve is the media/quote attachment link.
  const tail = text.parts[text.parts.length - 1];
  if (tail && tail.t === 'link' && /^https?:\/\/t\.co\//.test(tail.href) && (media.length || quote)) text.parts.pop();
  if (quote && 'id' in quote) {
    const qid = `/status/${quote.id}`;
    text.parts = text.parts.filter((p) => !(p.t === 'link' && p.href.includes(qid)));
  }
  trimTail(text.parts);

  const { card, poll } = parseCard(t.card);
  if (card) {
    // The card already shows the link; keep the text link only if it is mid-sentence.
    const last = text.parts[text.parts.length - 1];
    if (last && last.t === 'link' && media.length === 0) text.parts.pop();
    trimTail(text.parts);
  }

  return {
    id,
    author,
    createdAt: snowflakeTime(id) || num(t.details?.created_at_ms) || Date.parse(legacy.created_at) || 0,
    text: text.parts,
    plain: text.plain,
    isLong: !!note?.text,
    lang: legacy.lang,
    media,
    quote,
    card,
    poll,
    replyToHandle: legacy.in_reply_to_screen_name ?? undefined,
    replyToId: legacy.in_reply_to_status_id_str ?? undefined,
    counts: {
      replies: num(legacy.reply_count),
      reposts: num(legacy.retweet_count),
      likes: num(legacy.favorite_count),
      quotes: num(legacy.quote_count),
      bookmarks: num(legacy.bookmark_count),
      views: t.views?.count != null ? num(t.views.count) : undefined,
    },
    viewer: {
      liked: !!legacy.favorited,
      reposted: !!legacy.retweeted,
      bookmarked: !!legacy.bookmarked,
    },
    communityNote: t.birdwatch_pivot?.subtitle?.text ?? undefined,
  };
}

/** A TimelineTweet item → post (+ who reposted it). */
function parseTweetItem(itemContent: Json): { post: Post; repostedBy?: UserRef; context?: string } | null {
  if (!itemContent) return null;
  if (itemContent.promotedMetadata || itemContent.promoted_metadata) return null;
  const type = itemContent.itemType ?? itemContent.item_type ?? itemContent.__typename;
  if (type !== 'TimelineTweet') return null;
  const raw = itemContent.tweet_results?.result;
  if (!raw || raw.promotedMetadata || raw.promoted_metadata) return null;
  const wrapper = unwrapTweet(raw);
  if (!wrapper) return null;

  const retweeted = repostedResult(wrapper);
  let post: Post | null;
  let repostedBy: UserRef | undefined;
  if (retweeted) {
    post = parsePost(retweeted);
    repostedBy = parseUser(wrapper.core?.user_results?.result) ?? undefined;
  } else {
    post = parsePost(wrapper);
  }
  if (!post) return null;
  const context: string | undefined = itemContent.socialContext?.text ?? itemContent.social_context?.text ?? undefined;
  return { post, repostedBy, context };
}

function makeItem(posts: Post[], repostedBy?: UserRef, context?: string): FeedItem {
  const main = posts[posts.length - 1];
  return { key: `p:${main.id}`, postIds: posts.map((p) => p.id), posts, repostedBy, context };
}

function entryKind(content: Json): string {
  return content?.entryType ?? content?.entry_type ?? content?.__typename ?? '';
}

export function parseTimeline(json: Json): ParsedTimeline {
  const out: ParsedTimeline = { items: [], skipped: 0, errors: [] };
  const instructions = findInstructions(json);
  if (!instructions) {
    if (json?.errors?.length) out.errors.push(String(json.errors[0]?.message ?? 'API error'));
    return out;
  }

  const handleCursor = (content: Json) => {
    for (const c of [content, content?.itemContent, content?.content]) {
      const type = c?.cursorType ?? c?.cursor_type;
      if (!type) continue;
      if (type === 'Top') out.topCursor = c.value;
      else if (type === 'Bottom') out.bottomCursor = c.value;
      return;
    }
  };

  const handleEntry = (entry: Json) => {
    const entryId: string = entry?.entryId ?? entry?.entry_id ?? '';
    const content = entry?.content;
    const kind = entryKind(content);
    try {
      if (kind === 'TimelineTimelineCursor' || kind === 'TimelineCursor' || entryId.startsWith('cursor-')) {
        handleCursor(content);
        return;
      }
      if (entryId.startsWith('promoted-')) {
        out.skipped++;
        return;
      }
      if (kind === 'TimelineTimelineItem' || kind === 'TimelineTweet') {
        // Newer responses may put the TimelineTweet directly in `content`.
        const parsed = parseTweetItem(kind === 'TimelineTweet' ? content : (content.itemContent ?? content.content));
        if (parsed) out.items.push(makeItem([parsed.post], parsed.repostedBy, parsed.context));
        else out.skipped++;
        return;
      }
      if (kind === 'TimelineTimelineModule') {
        const moduleItems: Json[] = (content.items ?? content.timelineModule?.items ?? []).filter(
          (mi: Json) => !String(mi?.entryId ?? mi?.entry_id ?? '').includes('promoted'),
        );
        const parsed = moduleItems.map((mi) => parseTweetItem(mi?.item?.itemContent ?? mi?.item?.content ?? mi?.content));
        if (parsed.length === 0 || parsed.some((p) => !p)) {
          out.skipped++; // who-to-follow, topics, ads carousels…
          return;
        }
        const posts = parsed.map((p) => p!.post);
        const first = parsed[0]!;
        out.items.push(makeItem(posts, posts.length === 1 ? first.repostedBy : undefined, first.context));
        return;
      }
      out.skipped++;
    } catch (err) {
      out.skipped++;
      out.errors.push(`${entryId}: ${(err as Error).message}`);
    }
  };

  for (const ins of instructions) {
    const type = ins?.type ?? ins?.__typename;
    if (type === 'TimelineAddEntries') {
      for (const entry of ins.entries ?? []) handleEntry(entry);
    } else if (type === 'TimelineReplaceEntry' || type === 'TimelinePinEntry') {
      if (ins.entry) handleEntry(ins.entry);
    } else if (type === 'TimelineShowAlert') {
      const users: Json[] = ins.usersResults ?? ins.users_results ?? [];
      const avatars = users
        .map((u) => parseUser(u?.result)?.avatar)
        .filter((a): a is string => !!a)
        .slice(0, 3);
      const count = Number(/\d+/.exec(ins.richText?.text ?? ins.rich_text?.text ?? '')?.[0]);
      out.alert = { count: Number.isFinite(count) ? count : undefined, avatars };
    }
  }

  // Dedupe within one response (X sometimes repeats a post inside a module).
  const seen = new Set<string>();
  out.items = out.items.filter((it) => (seen.has(it.key) ? false : (seen.add(it.key), true)));
  return out;
}

/** Field names (never values) of the posts in a response, for the debug report. */
export function describeShape(json: Json): string {
  const posts: Json[] = [];
  const visit = (o: Json, d: number) => {
    if (posts.length >= 40 || !o || typeof o !== 'object' || d > 16) return;
    const r = o.tweet_results?.result;
    if (r) posts.push(unwrapTweet(r) ?? r);
    for (const k of Object.keys(o)) visit(o[k], d + 1);
  };
  visit(json, 0);
  if (!posts.length) return 'no posts found in the last response';
  const keys = (o: Json) => (o && typeof o === 'object' ? Object.keys(o).sort().join(',') : '-');
  const p = posts[0];
  const withMedia = posts.find((x) => x.media_entities2?.length || x.legacy?.extended_entities?.media?.length);
  const m0 = withMedia?.media_entities2?.[0] ?? withMedia?.legacy?.extended_entities?.media?.[0];
  return [
    `post: ${keys(p)}`,
    `post.legacy: ${keys(p.legacy)}`,
    `post.details: ${keys(p.details)}`,
    `post.counts: ${keys(p.counts)}`,
    `post.perspective: ${keys(p.perspective)}`,
    `media[0]: ${keys(m0)}`,
    `media[0].media_info: ${keys(m0?.media_info)}`,
  ].join('\n');
}

/** Schema labels worth printing as values (type names, never content). */
const LABEL_KEYS = new Set(['__typename', 'type', 'entryType', 'entry_type', 'itemType', 'item_type', 'cursorType', 'cursor_type', 'displayType', 'display_type']);
const SKIP_KEYS = new Set(['tweet_results', 'user_results', 'result']);

/**
 * The response's layout down to the entries: keys plus schema type names, never values.
 * Distinct entry shapes are listed once each with a count. For the debug report.
 */
export function describeResponse(json: Json, budget = 4000): string {
  const shape = (v: Json, depth: number): string => {
    if (v === null || v === undefined) return 'null';
    if (Array.isArray(v)) {
      const kinds = new Map<string, number>();
      for (const x of v.slice(0, 200)) {
        const k = shape(x, depth + 1);
        kinds.set(k, (kinds.get(k) ?? 0) + 1);
      }
      return `[${[...kinds.entries()].slice(0, 6).map(([k, n]) => (n > 1 ? `${n}× ${k}` : k)).join(' | ')}]`;
    }
    if (typeof v !== 'object') return typeof v;
    if (depth > 7) return '{…}';
    const parts: string[] = [];
    for (const k of Object.keys(v).sort()) {
      if (LABEL_KEYS.has(k) && typeof v[k] === 'string') parts.push(`${k}=${v[k]}`);
      else if (SKIP_KEYS.has(k)) parts.push(`${k}:{post/user}`);
      else parts.push(`${k}:${shape(v[k], depth + 1)}`);
    }
    return `{${parts.join(', ')}}`;
  };
  const instructions = findInstructions(json);
  const out = instructions ? shape(instructions, 0) : `no instructions; top level: ${shape(json, 5)}`;
  return out.length > budget ? `${out.slice(0, budget)}…` : out;
}
