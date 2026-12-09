/**
 * X's newer post shape (late 2026): `legacy` keeps little; text in `details`, counters in
 * `counts`, viewer flags in `perspective`, links/mentions/media in top-level lists.
 * Synthetic, modelled on OldTweetDeck PR #567's description of TweetDetail responses.
 */
import { describe, expect, it } from 'vitest';
import type { Post } from '../src/content/timeline/model';
import { describeShape, parseTimeline } from '../src/content/timeline/parse';

const user = (id: string, handle: string) => ({
  __typename: 'User',
  rest_id: id,
  core: { name: handle.toUpperCase(), screen_name: handle },
  avatar: { image_url: `https://pbs.twimg.com/profile_images/${id}/a_normal.jpg` },
});

const newTweet = (id: string, extra: Record<string, unknown> = {}) => ({
  __typename: 'Tweet',
  rest_id: id,
  core: { user_results: { result: user('9', 'dana') } },
  views: { count: '1000' },
  legacy: { lang: 'en', conversation_id_str: id, entities: {} },
  details: {
    full_text: 'Look &amp; see https://t.co/link1 @eve #neo https://t.co/media9',
    display_text_range: [0, 52],
    created_at_ms: 1765000000000,
    hashtag_entities: [{ text: 'neo', indices: [42, 46] }],
  },
  counts: { favorite_count: 12, retweet_count: 3, reply_count: 4, quote_count: 1, bookmark_count: 2 },
  perspective: { favorited: true, retweeted: false },
  url_entities: [{ url: 'https://t.co/link1', expanded_url: 'https://example.com/a', display_url: 'example.com/a', indices: [14, 37] }],
  mention_entities: [{ username: 'eve', indices: [38, 42] }],
  media_entities2: [
    {
      media_key: '3_1',
      media_info: { __typename: 'ApiImage', original_img_url: 'https://pbs.twimg.com/media/ABC.jpg', original_img_width: 1200, original_img_height: 800 },
    },
  ],
  ...extra,
});

const timeline = (results: object[]) => ({
  data: {
    home: {
      home_timeline_urt: {
        instructions: [
          {
            type: 'TimelineAddEntries',
            entries: results.map((result, i) => ({
              entryId: `tweet-${i}`,
              content: { entryType: 'TimelineTimelineItem', itemContent: { itemType: 'TimelineTweet', tweet_results: { result } } },
            })),
          },
        ],
      },
    },
  },
});

const textOf = (p: Post) => p.text.map((t) => t.text).join('');

describe('parser, newer post shape', () => {
  const [item] = parseTimeline(timeline([newTweet('2001')])).items;
  const p = item.posts[0];

  it('reads text and entities from details / top-level lists, dropping the media link', () => {
    expect(textOf(p)).toBe('Look & see example.com/a @eve #neo');
    expect(p.text.find((t) => t.t === 'link')).toMatchObject({ href: 'https://example.com/a' });
    expect(p.text.filter((t) => t.t !== 'text').map((t) => t.t)).toEqual(['link', 'mention', 'hashtag']);
  });

  it('reads counts, viewer state and media', () => {
    expect(p.counts).toMatchObject({ likes: 12, reposts: 3, replies: 4, quotes: 1, bookmarks: 2, views: 1000 });
    expect(p.viewer).toEqual({ liked: true, reposted: false, bookmarked: false });
    expect(p.media).toEqual([{ kind: 'photo', url: 'https://pbs.twimg.com/media/ABC.jpg', width: 1200, height: 800, alt: undefined }]);
  });

  it('reads videos with bit_rate variants and a preview image', () => {
    const [v] = parseTimeline(
      timeline([
        newTweet('2002', {
          media_entities2: [
            {
              media_info: {
                __typename: 'ApiVideo',
                aspect_ratio: { numerator: 16, denominator: 9 },
                duration_millis: 5000,
                preview_image: { original_img_url: 'https://pbs.twimg.com/amplify_video_thumb/1/img/P.jpg' },
                variants: [
                  { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/a.m3u8' },
                  { content_type: 'video/mp4', bit_rate: 832000, url: 'https://video.twimg.com/lo.mp4' },
                  { content_type: 'video/mp4', bit_rate: 2176000, url: 'https://video.twimg.com/hi.mp4' },
                ],
              },
            },
          ],
        }),
      ]),
    ).items[0].posts[0].media;
    expect(v).toMatchObject({ kind: 'video', url: 'https://pbs.twimg.com/amplify_video_thumb/1/img/P.jpg', width: 16, height: 9, durationMs: 5000 });
    expect(v.variants?.map((x) => x.bitrate)).toEqual([2176000, 832000]);
  });

  it('unwraps reposts nested under retweeted_status_results', () => {
    const wrapper = newTweet('2003', {
      core: { user_results: { result: user('7', 'rita') } },
      details: { full_text: 'RT @dana: …' },
      retweeted_status_results: { result: newTweet('2001') },
    });
    const [it] = parseTimeline(timeline([wrapper])).items;
    expect(it.posts[0].id).toBe('2001');
    expect(it.repostedBy?.handle).toBe('rita');
  });

  it('reads quotes from quoted_tweet_results and drops their link', () => {
    const q = newTweet('2004', {
      details: { full_text: 'So true https://t.co/q1' },
      url_entities: [{ url: 'https://t.co/q1', expanded_url: 'https://x.com/dana/status/2001', display_url: 'x.com/dana/status/2001' }],
      media_entities2: [],
      quoted_tweet_results: { result: newTweet('2001') },
    });
    const post = parseTimeline(timeline([q])).items[0].posts[0];
    expect(textOf(post)).toBe('So true');
    expect(post.quote && 'id' in post.quote ? post.quote.id : null).toBe('2001');
  });

  it('reads replies from reply_to_results', () => {
    const r = newTweet('2005', {
      reply_to_results: { rest_id: '2001' },
      reply_to_user_results: { rest_id: '9', result: { core: { screen_name: 'dana' } } },
    });
    const post = parseTimeline(timeline([r])).items[0].posts[0];
    expect(post).toMatchObject({ replyToId: '2001', replyToHandle: 'dana' });
  });

  it('lists field names (not values) for the debug report', () => {
    const shape = describeShape(timeline([newTweet('2001')]));
    expect(shape).toContain('post.details: created_at_ms,display_text_range,full_text,hashtag_entities');
    expect(shape).toContain('media[0].media_info: __typename,original_img_height,original_img_url,original_img_width');
    expect(shape).not.toContain('Look');
  });

  it('reads snake_case cursors and entry ids, drops snake_case promoted posts', () => {
    const json = {
      data: {
        home: {
          home_timeline_urt: {
            instructions: [
              {
                __typename: 'TimelineAddEntries',
                entries: [
                  { entry_id: 'tweet-1', content: { __typename: 'TimelineTimelineItem', content: { __typename: 'TimelineTweet', tweet_results: { result: newTweet('2101') } } } },
                  { entry_id: 'tweet-2', content: { __typename: 'TimelineTimelineItem', content: { __typename: 'TimelineTweet', promoted_metadata: {}, tweet_results: { result: newTweet('2102') } } } },
                  { entry_id: 'cursor-top-1', content: { __typename: 'TimelineTimelineCursor', cursor_type: 'Top', value: 'T' } },
                  { entry_id: 'cursor-bottom-1', content: { __typename: 'TimelineTimelineCursor', cursor_type: 'Bottom', value: 'B' } },
                ],
              },
            ],
          },
        },
      },
    };
    const r = parseTimeline(json);
    expect(r.items.map((i) => i.key)).toEqual(['p:2101']);
    expect(r.topCursor).toBe('T');
    expect(r.bottomCursor).toBe('B');
  });

  it('reads old-style media entities inside media_entities2, including video', () => {
    const post = parseTimeline(
      timeline([
        newTweet('2103', {
          media_entities2: [
            {
              __typename: 'MediaEntity',
              type: 'video',
              id_str: '1',
              media_url_https: 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/T.jpg',
              original_info: { width: 1280, height: 720 },
              video_info: { duration_millis: 3000, variants: [{ content_type: 'video/mp4', bitrate: 950000, url: 'https://video.twimg.com/v.mp4' }] },
            },
          ],
        }),
      ]),
    ).items[0].posts[0];
    expect(post.media[0]).toMatchObject({ kind: 'video', width: 1280, height: 720, durationMs: 3000 });
    expect(post.media[0].variants?.[0].url).toBe('https://video.twimg.com/v.mp4');
  });
});
