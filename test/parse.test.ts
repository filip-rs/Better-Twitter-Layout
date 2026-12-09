import { describe, expect, it } from 'vitest';
import { findInstructions, parsePost, parseTimeline, snowflakeTime } from '../src/content/timeline/parse';
import type { FeedItem, Post } from '../src/content/timeline/model';
import { sampleHome } from './fixtures/sample';

const parsed = parseTimeline(sampleHome);
const byId = (id: string): FeedItem => {
  const it = parsed.items.find((i) => i.postIds.includes(id));
  if (!it) throw new Error(`no item ${id}`);
  return it;
};
const textOf = (p: Post) => p.text.map((t) => t.text).join('');

describe('parseTimeline', () => {
  it('finds instructions regardless of the endpoint path', () => {
    expect(findInstructions({ data: { list: { tweets_timeline: { timeline: { instructions: [1] } } } } })).toEqual([1]);
    expect(findInstructions({ data: {} })).toBeNull();
  });

  it('keeps posts, threads and reposts; drops promoted, who-to-follow, tombstones and dupes', () => {
    expect(parsed.items.map((i) => i.key)).toEqual(['p:1001', 'p:1002', 'p:1003', 'p:1004', 'p:1006', 'p:1007']);
    expect(parsed.skipped).toBe(3); // promoted + who-to-follow + tombstone
    expect(parsed.errors).toEqual([]);
  });

  it('reads cursors and the new-posts alert', () => {
    expect(parsed.topCursor).toBe('TOP1');
    expect(parsed.bottomCursor).toBe('BOTTOM1');
    expect(parsed.alert?.count).toBe(12);
    expect(parsed.alert?.avatars).toHaveLength(2);
  });

  it('builds rich text: decodes entities, links urls/mentions/tags, drops the media link', () => {
    const p = byId('1001').posts[0];
    expect(textOf(p)).toBe('Hello & welcome #Neo to example.com/page @bob $TSLA');
    const kinds = p.text.filter((t) => t.t !== 'text').map((t) => t.t);
    expect(kinds).toEqual(['hashtag', 'link', 'mention', 'cashtag']);
    const link = p.text.find((t) => t.t === 'link');
    expect(link).toMatchObject({ href: 'https://example.com/page' });
    expect(p.media).toEqual([{ kind: 'photo', url: 'https://pbs.twimg.com/media/P1.jpg', width: 1200, height: 800, alt: undefined }]);
    expect(p.author.avatar).toContain('_bigger.');
    expect(p.counts.views).toBe(1234);
  });

  it('strips the auto reply prefix and records who is replied to', () => {
    const p = byId('1002').posts[0];
    expect(textOf(p)).toBe('I agree');
    expect(p.replyToHandle).toBe('alice');
    // new-style user fields (core / avatar / privacy)
    expect(p.author).toMatchObject({ handle: 'bob', name: 'Bob', protected: true, verified: 'none' });
    expect(p.author.avatar).toContain('/2/b_bigger.jpg');
  });

  it('unwraps reposts to the original, keeping who reposted', () => {
    const it = byId('1003');
    expect(it.posts[0].id).toBe('1003');
    expect(it.repostedBy?.handle).toBe('carol');
    expect(it.posts[0].viewer.liked).toBe(true);
  });

  it('parses quotes (through visibility wrappers) and hides the quote link', () => {
    const p = byId('1004').posts[0];
    expect(textOf(p)).toBe('look at this');
    expect(p.quote && 'id' in p.quote ? p.quote.id : null).toBe('1001');
  });

  it('turns conversation modules into one thread item (main post last)', () => {
    const it = byId('1006');
    expect(it.postIds).toEqual(['1005', '1006']);
    expect(textOf(it.posts[1])).toBe('answer');
  });

  it('prefers note_tweet text, picks mp4 variants, parses link cards', () => {
    const p = byId('1007').posts[0];
    expect(p.isLong).toBe(true);
    expect(textOf(p)).toBe('A very long post with #Tags');
    expect(p.media[0].kind).toBe('video');
    expect(p.media[0].variants?.map((v) => v.bitrate)).toEqual([2176000, 832000]);
    expect(p.card).toMatchObject({ url: 'https://t.co/card', title: 'Card title', domain: 'example.com', large: true });
  });

  it('never throws on garbage', () => {
    expect(parseTimeline(null).items).toEqual([]);
    expect(parseTimeline({ errors: [{ message: 'Rate limit' }] }).errors).toEqual(['Rate limit']);
    expect(parsePost({ __typename: 'TweetTombstone' })).toBeNull();
    expect(
      parseTimeline({ data: { x: { instructions: [{ type: 'TimelineAddEntries', entries: [{ entryId: 'tweet-1', content: { entryType: 'TimelineTimelineItem', itemContent: { itemType: 'TimelineTweet', tweet_results: { result: { legacy: {} } } } } }] }] } } }).items,
    ).toEqual([]);
  });

  it('derives timestamps from snowflake ids', () => {
    expect(new Date(snowflakeTime('1600000000000000000')).getUTCFullYear()).toBe(2022);
  });
});
