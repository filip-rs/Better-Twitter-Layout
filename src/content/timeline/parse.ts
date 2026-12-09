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
  if (!r || !r.legacy || r.__typename === 'TweetTombstone' || r.__typename === 'TweetUnavailable') return null;
  return r;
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
  const list: Json[] = legacy.extended_entities?.media ?? legacy.entities?.media ?? [];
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

/** Parses one Tweet result (already unwrapped or not). `depth` limits quote nesting. */
export function parsePost(result: Json, depth = 0): Post | null {
  const t = unwrapTweet(result);
  if (!t) return null;
  const legacy = t.legacy;
  const author = parseUser(t.core?.user_results?.result ?? t.core?.user_result?.result);
  if (!author) return null;
  const id = String(t.rest_id ?? legacy.id_str ?? '');
  if (!id) return null;

  const note = t.note_tweet?.note_tweet_results?.result;
  const media = parseMedia(legacy);
  const quotedPermalink = legacy.quoted_status_permalink;
  const dropUrls = [
    ...((legacy.extended_entities?.media ?? legacy.entities?.media ?? []) as Json[]).map((m) => m.url as string),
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
  const quotedRaw = t.quoted_status_result?.result;
  if (quotedRaw && depth < 1) {
    quote = parsePost(quotedRaw, depth + 1) ?? {
      tombstone: quotedRaw?.tombstone?.text?.text ?? 'This post is unavailable.',
    };
  }

  const { card, poll } = parseCard(t.card);
  if (card) {
    // The card already shows the link; keep the text link only if it is mid-sentence.
    const last = text.parts[text.parts.length - 1];
    if (last && last.t === 'link' && media.length === 0) text.parts.pop();
  }

  return {
    id,
    author,
    createdAt: snowflakeTime(id) || Date.parse(legacy.created_at) || 0,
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
  if (itemContent.promotedMetadata) return null;
  const type = itemContent.itemType ?? itemContent.__typename;
  if (type !== 'TimelineTweet') return null;
  const raw = itemContent.tweet_results?.result;
  if (!raw || raw.promotedMetadata) return null;
  const wrapper = unwrapTweet(raw);
  if (!wrapper) return null;

  const retweeted = wrapper.legacy?.retweeted_status_result?.result ?? wrapper.retweeted_status_result?.result;
  let post: Post | null;
  let repostedBy: UserRef | undefined;
  if (retweeted) {
    post = parsePost(retweeted);
    repostedBy = parseUser(wrapper.core?.user_results?.result) ?? undefined;
  } else {
    post = parsePost(wrapper);
  }
  if (!post) return null;
  const context: string | undefined = itemContent.socialContext?.text ?? undefined;
  return { post, repostedBy, context };
}

function makeItem(posts: Post[], repostedBy?: UserRef, context?: string): FeedItem {
  const main = posts[posts.length - 1];
  return { key: `p:${main.id}`, postIds: posts.map((p) => p.id), posts, repostedBy, context };
}

function entryKind(content: Json): string {
  return content?.entryType ?? content?.__typename ?? '';
}

export function parseTimeline(json: Json): ParsedTimeline {
  const out: ParsedTimeline = { items: [], skipped: 0, errors: [] };
  const instructions = findInstructions(json);
  if (!instructions) {
    if (json?.errors?.length) out.errors.push(String(json.errors[0]?.message ?? 'API error'));
    return out;
  }

  const handleCursor = (content: Json) => {
    const type = content?.cursorType;
    if (type === 'Top') out.topCursor = content.value;
    else if (type === 'Bottom') out.bottomCursor = content.value;
  };

  const handleEntry = (entry: Json) => {
    const entryId: string = entry?.entryId ?? '';
    const content = entry?.content;
    const kind = entryKind(content);
    try {
      if (kind === 'TimelineTimelineCursor' || entryId.startsWith('cursor-')) {
        handleCursor(content?.itemContent ?? content);
        return;
      }
      if (entryId.startsWith('promoted-')) {
        out.skipped++;
        return;
      }
      if (kind === 'TimelineTimelineItem') {
        const parsed = parseTweetItem(content.itemContent ?? content.content);
        if (parsed) out.items.push(makeItem([parsed.post], parsed.repostedBy, parsed.context));
        else out.skipped++;
        return;
      }
      if (kind === 'TimelineTimelineModule') {
        const moduleItems: Json[] = content.items ?? [];
        const parsed = moduleItems.map((mi) => parseTweetItem(mi?.item?.itemContent ?? mi?.item?.content));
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
      const users: Json[] = ins.usersResults ?? [];
      const avatars = users
        .map((u) => parseUser(u?.result)?.avatar)
        .filter((a): a is string => !!a)
        .slice(0, 3);
      const count = Number(/\d+/.exec(ins.richText?.text ?? '')?.[0]);
      out.alert = { count: Number.isFinite(count) ? count : undefined, avatars };
    }
  }

  // Dedupe within one response (X sometimes repeats a post inside a module).
  const seen = new Set<string>();
  out.items = out.items.filter((it) => (seen.has(it.key) ? false : (seen.add(it.key), true)));
  return out;
}
