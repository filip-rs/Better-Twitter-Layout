/**
 * Synthetic HomeTimeline response in X's URT shape (hand-written, no real user data).
 * Covers: plain post, reply with prefix mentions, repost, quote, conversation module,
 * promoted entry, who-to-follow module, long (note) post, video, card, tombstone,
 * TweetWithVisibilityResults, new-style user.core fields, cursors, ShowAlert.
 */

const legacyUser = (id: string, handle: string, name: string) => ({
  __typename: 'User',
  rest_id: id,
  is_blue_verified: true,
  legacy: { name, screen_name: handle, profile_image_url_https: `https://pbs.twimg.com/profile_images/${id}/a_normal.jpg` },
});

const coreUser = (id: string, handle: string, name: string) => ({
  __typename: 'User',
  rest_id: id,
  is_blue_verified: false,
  core: { name, screen_name: handle },
  avatar: { image_url: `https://pbs.twimg.com/profile_images/${id}/b_normal.jpg` },
  verification: { verified: false },
  privacy: { protected: true },
  legacy: {},
});

export const tweet = (id: string, user: object, legacy: Record<string, unknown>, extra: Record<string, unknown> = {}) => ({
  __typename: 'Tweet',
  rest_id: id,
  core: { user_results: { result: user } },
  views: { count: '1234', state: 'EnabledWithCount' },
  legacy: {
    id_str: id,
    full_text: '',
    favorite_count: 5,
    retweet_count: 2,
    reply_count: 1,
    quote_count: 0,
    bookmark_count: 0,
    favorited: false,
    retweeted: false,
    bookmarked: false,
    lang: 'en',
    entities: { urls: [], user_mentions: [], hashtags: [], symbols: [] },
    ...legacy,
  },
  ...extra,
});

const item = (entryId: string, result: object, more: Record<string, unknown> = {}) => ({
  entryId,
  sortIndex: '1',
  content: {
    entryType: 'TimelineTimelineItem',
    __typename: 'TimelineTimelineItem',
    itemContent: { itemType: 'TimelineTweet', __typename: 'TimelineTweet', tweet_results: { result }, tweetDisplayType: 'Tweet', ...more },
  },
});

const alice = legacyUser('1', 'alice', 'Alice');
const bob = coreUser('2', 'bob', 'Bob');
const carol = legacyUser('3', 'carol', 'Carol');

export const sampleHome = {
  data: {
    home: {
      home_timeline_urt: {
        instructions: [
          {
            type: 'TimelineAddEntries',
            entries: [
              item(
                'tweet-1001',
                tweet('1001', alice, {
                  full_text: 'Hello &amp; welcome #Neo to https://t.co/abc @bob $TSLA https://t.co/media1',
                  display_text_range: [0, 65],
                  entities: {
                    urls: [{ url: 'https://t.co/abc', expanded_url: 'https://example.com/page', display_url: 'example.com/page' }],
                    user_mentions: [{ screen_name: 'bob' }],
                    hashtags: [{ text: 'Neo' }],
                    symbols: [{ text: 'TSLA' }],
                  },
                  extended_entities: {
                    media: [
                      { type: 'photo', url: 'https://t.co/media1', media_url_https: 'https://pbs.twimg.com/media/P1.jpg', original_info: { width: 1200, height: 800 } },
                    ],
                  },
                }),
              ),
              item(
                'tweet-1002',
                tweet('1002', bob, {
                  full_text: '@alice @carol I agree',
                  display_text_range: [14, 21],
                  in_reply_to_screen_name: 'alice',
                  in_reply_to_status_id_str: '1001',
                  entities: { user_mentions: [{ screen_name: 'alice' }, { screen_name: 'carol' }] },
                }),
              ),
              // Repost by carol of alice's 1003
              item(
                'tweet-2001',
                tweet('2001', carol, {
                  full_text: 'RT @alice: original',
                  retweeted_status_result: { result: tweet('1003', alice, { full_text: 'original post', favorited: true }) },
                }),
              ),
              // Quote with visibility wrapper
              item('tweet-1004', {
                __typename: 'TweetWithVisibilityResults',
                tweet: tweet(
                  '1004',
                  carol,
                  {
                    full_text: 'look at this https://t.co/q',
                    is_quote_status: true,
                    quoted_status_permalink: { url: 'https://t.co/q', expanded: 'https://x.com/alice/status/1001', display: 'x.com/alice/status/1001' },
                    entities: { urls: [{ url: 'https://t.co/q', expanded_url: 'https://x.com/alice/status/1001', display_url: 'x.com/alice/status/1001' }] },
                  },
                  { quoted_status_result: { result: tweet('1001', alice, { full_text: 'quoted text' }) } },
                ),
              }),
              // Promoted
              item('promoted-tweet-9', tweet('9', alice, { full_text: 'buy stuff' }), { promotedMetadata: { advertiser_results: {} } }),
              // Conversation module (bob → alice)
              {
                entryId: 'home-conversation-77',
                sortIndex: '1',
                content: {
                  entryType: 'TimelineTimelineModule',
                  __typename: 'TimelineTimelineModule',
                  displayType: 'VerticalConversation',
                  items: [
                    { entryId: 'home-conversation-77-tweet-1005', item: { itemContent: { itemType: 'TimelineTweet', tweet_results: { result: tweet('1005', bob, { full_text: 'question?' }) } } } },
                    { entryId: 'home-conversation-77-tweet-1006', item: { itemContent: { itemType: 'TimelineTweet', tweet_results: { result: tweet('1006', alice, { full_text: '@bob answer', display_text_range: [5, 11] }) } } } },
                  ],
                },
              },
              // Who to follow
              {
                entryId: 'who-to-follow-1',
                content: {
                  entryType: 'TimelineTimelineModule',
                  items: [{ entryId: 'x', item: { itemContent: { itemType: 'TimelineUser', user_results: { result: alice } } } }],
                },
              },
              // Long post + video + card
              item(
                'tweet-1007',
                tweet(
                  '1007',
                  alice,
                  {
                    full_text: 'truncated… https://t.co/vid',
                    extended_entities: {
                      media: [
                        {
                          type: 'video',
                          url: 'https://t.co/vid',
                          media_url_https: 'https://pbs.twimg.com/ext_tw_video_thumb/1/pu/img/V.jpg',
                          original_info: { width: 1920, height: 1080 },
                          video_info: {
                            duration_millis: 65000,
                            variants: [
                              { content_type: 'application/x-mpegURL', url: 'https://video.twimg.com/v.m3u8' },
                              { content_type: 'video/mp4', bitrate: 832000, url: 'https://video.twimg.com/480.mp4' },
                              { content_type: 'video/mp4', bitrate: 2176000, url: 'https://video.twimg.com/720.mp4' },
                            ],
                          },
                        },
                      ],
                    },
                  },
                  {
                    note_tweet: { is_expandable: true, note_tweet_results: { result: { text: 'A very long post with #Tags', entity_set: { hashtags: [{ text: 'Tags' }] } } } },
                    card: {
                      rest_id: 'card1',
                      legacy: {
                        name: 'summary_large_image',
                        url: 'https://t.co/card',
                        binding_values: [
                          { key: 'title', value: { type: 'STRING', string_value: 'Card title' } },
                          { key: 'vanity_url', value: { type: 'STRING', string_value: 'example.com' } },
                          { key: 'summary_photo_image_large', value: { type: 'IMAGE', image_value: { url: 'https://pbs.twimg.com/card_img/1.jpg', width: 800, height: 418 } } },
                        ],
                      },
                    },
                  },
                ),
              ),
              // Tombstone
              item('tweet-1008', { __typename: 'TweetTombstone', tombstone: { text: { text: 'This Post is unavailable.' } } }),
              // Duplicate of 1001 inside the same response
              item('tweet-1001-dup', tweet('1001', alice, { full_text: 'dup' })),
              { entryId: 'cursor-top-1', content: { entryType: 'TimelineTimelineCursor', __typename: 'TimelineTimelineCursor', value: 'TOP1', cursorType: 'Top' } },
              { entryId: 'cursor-bottom-1', content: { entryType: 'TimelineTimelineCursor', __typename: 'TimelineTimelineCursor', value: 'BOTTOM1', cursorType: 'Bottom' } },
            ],
          },
          {
            type: 'TimelineShowAlert',
            alertType: 'NewTweets',
            usersResults: [{ result: alice }, { result: bob }],
            richText: { text: 'Show 12 posts' },
          },
        ],
      },
    },
  },
};

/** Minimal page with given post ids and cursors. */
export function page(ids: string[], top: string, bottom: string) {
  return {
    data: {
      home: {
        home_timeline_urt: {
          instructions: [
            {
              type: 'TimelineAddEntries',
              entries: [
                ...ids.map((id) => item(`tweet-${id}`, tweet(id, alice, { full_text: `post ${id}` }))),
                { entryId: `cursor-top-${top}`, content: { entryType: 'TimelineTimelineCursor', value: top, cursorType: 'Top' } },
                { entryId: `cursor-bottom-${bottom}`, content: { entryType: 'TimelineTimelineCursor', value: bottom, cursorType: 'Bottom' } },
              ],
            },
          ],
        },
      },
    },
  };
}
