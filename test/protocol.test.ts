import { describe, expect, it } from 'vitest';
import { decodeCapture, encodeCapture, extractVariables, matchOp } from '../src/shared/protocol';
import { decodeMsg, encodeMsg } from '../src/shared/frames';
import { isModalRoute, isHome } from '../src/content/route';

describe('protocol', () => {
  it('matches operations by name, whatever the query id', () => {
    expect(matchOp('https://x.com/i/api/graphql/AbC-12_x/HomeTimeline?variables=%7B%7D')).toBe('HomeTimeline');
    expect(matchOp('/i/api/graphql/zz/HomeLatestTimeline')).toBe('HomeLatestTimeline');
    expect(matchOp('/i/api/graphql/zz/HomeTimelineX')).toBeNull();
    expect(matchOp('/i/api/graphql/zz/UserTweets')).toBeNull();
  });

  it('round-trips captures, including bodies with newlines', () => {
    const s = encodeCapture({ op: 'HomeTimeline', variables: { cursor: 'c' }, status: 200 }, '{\n"a":1}');
    expect(decodeCapture(s)).toEqual({ meta: { op: 'HomeTimeline', variables: { cursor: 'c' }, status: 200 }, body: '{\n"a":1}' });
  });

  it('extracts variables from POST bodies and query strings', () => {
    expect(extractVariables('/x', JSON.stringify({ variables: { cursor: 'b' }, features: {} }))).toEqual({ cursor: 'b' });
    expect(extractVariables('/x?variables=' + encodeURIComponent('{"listId":"5"}'), null)).toEqual({ listId: '5' });
    expect(extractVariables('/x', 'not json')).toBeNull();
  });

  it('round-trips frame messages and ignores foreign ones', () => {
    expect(decodeMsg(encodeMsg({ neo: 'worker-ready' }))).toEqual({ neo: 'worker-ready' });
    expect(decodeMsg({ type: 'other' })).toBeNull();
    expect(decodeMsg('hello')).toBeNull();
  });

  it('classifies routes', () => {
    expect(isHome('/home?x=1')).toBe(true);
    expect(isHome('/homey')).toBe(false);
    expect(isModalRoute('/compose/post')).toBe(true);
    expect(isModalRoute('/alice/status/1/photo/1')).toBe(true);
    expect(isModalRoute('/alice')).toBe(false);
    expect(isModalRoute('/i/bookmarks')).toBe(false);
  });
});
