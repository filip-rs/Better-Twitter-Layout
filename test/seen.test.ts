import { describe, expect, it } from 'vitest';
import { SeenStore, dayKey, shardsToPrune, type KV } from '../src/content/seen/seenStore';

class MemKV implements KV {
  data: Record<string, unknown> = {};
  async get() {
    return { ...this.data };
  }
  async set(items: Record<string, unknown>) {
    Object.assign(this.data, items);
  }
  async remove(keys: string[]) {
    for (const k of keys) delete this.data[k];
  }
}

describe('seen store', () => {
  it('prunes old shards and enforces the id budget', () => {
    const now = new Date(2026, 11, 8).getTime();
    const day = (n: number) => dayKey(now - n * 86_400_000);
    const shards = { [day(0)]: ['a'], [day(3)]: ['b', 'c'], [day(20)]: ['d'] };
    expect(shardsToPrune(shards, now)).toEqual([day(20)]);
    expect(shardsToPrune(shards, now, 14, 2)).toEqual([day(3), day(20)]);
  });

  it('loads, marks and persists to today\'s shard', async () => {
    const kv = new MemKV();
    kv.data[dayKey(Date.now() - 86_400_000)] = ['old1'];
    kv.data[dayKey(Date.now() - 40 * 86_400_000)] = ['ancient'];
    const s = new SeenStore(kv, () => true);
    await s.load();
    expect(s.has('old1')).toBe(true);
    expect(s.has('ancient')).toBe(false);
    s.mark(['n1', 'n2']);
    expect(s.allSeen(['n1', 'old1'])).toBe(true);
    expect(s.allSeen([])).toBe(false);
    await s.flush();
    expect(kv.data[dayKey(Date.now())]).toEqual(['n1', 'n2']);
  });

  it('does not persist when disabled', async () => {
    const kv = new MemKV();
    const s = new SeenStore(kv, () => false);
    s.mark(['x']);
    await s.flush();
    expect(Object.keys(kv.data)).toEqual([]);
    expect(s.has('x')).toBe(true);
  });
});
