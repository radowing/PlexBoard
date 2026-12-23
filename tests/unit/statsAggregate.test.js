import { describe, it, expect } from 'vitest';
import { aggregateStats } from '../../src/js/statsAggregate.js';

// Tests run with TZ=America/New_York (see vitest.config.js).
const NOW = new Date(2026, 2, 10, 12, 0, 0); // 10 March 2026, noon local

/** Epoch seconds for a local date and time. */
const at = (month, day, hour, minute = 0) =>
  Math.floor(new Date(2026, month - 1, day, hour, minute).getTime() / 1000);

const options = {
  days: 7,
  now: NOW,
  getDuration: (r) => r.duration ?? 0,
  getUser: (r) => r.user ?? 'Owner',
  getPlatform: (r) => r.platform ?? 'Unknown',
};

const keysOf = (agg) => agg.buckets.map((b) => b.key);

describe('aggregateStats', () => {
  it('returns zeroed buckets for no history', () => {
    const agg = aggregateStats([], options);
    expect(agg.totalPlays).toBe(0);
    expect(agg.totalDurationSec).toBe(0);
    expect(agg.uniqueUsers).toBe(0);
    expect(agg.uniqueTitles).toBe(0);
    expect(agg.avgDaily).toBe('0.0');
    expect(agg.bucketCounts).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(agg.bucketHours).toEqual([0, 0, 0, 0, 0, 0, 0]);
    expect(agg.hourBuckets).toHaveLength(24);
    expect(agg.topTitles).toEqual([]);
  });

  it('builds one local day per day of the window, oldest first, ending today', () => {
    const agg = aggregateStats([], options);
    expect(keysOf(agg)).toEqual([
      '2026-03-04',
      '2026-03-05',
      '2026-03-06',
      '2026-03-07',
      '2026-03-08',
      '2026-03-09',
      '2026-03-10',
    ]);
    expect(agg.buckets).toHaveLength(7);
  });

  it('keeps the window right across a daylight-saving change', () => {
    // Clocks in New York go forward on 8 March 2026.
    const agg = aggregateStats([], { ...options, days: 3 });
    expect(keysOf(agg)).toEqual(['2026-03-08', '2026-03-09', '2026-03-10']);
  });

  it('puts an evening play on its local day, not the next UTC day', () => {
    const agg = aggregateStats(
      [{ type: 'movie', ratingKey: '1', viewedAt: at(3, 9, 23, 30) }],
      options,
    );
    const i = keysOf(agg).indexOf('2026-03-09');
    expect(agg.bucketCounts[i]).toBe(1);
    expect(agg.bucketCounts[i + 1]).toBe(0);
    expect(agg.hourBuckets[23]).toBe(1);
  });

  it('counts plays and watch time per day', () => {
    const history = [
      { type: 'movie', ratingKey: '1', viewedAt: at(3, 10, 9), duration: 5400 },
      { type: 'movie', ratingKey: '2', viewedAt: at(3, 10, 20), duration: 1800 },
      { type: 'movie', ratingKey: '3', viewedAt: at(3, 4, 8), duration: 3600 },
    ];
    const agg = aggregateStats(history, options);
    expect(agg.bucketCounts).toEqual([1, 0, 0, 0, 0, 0, 2]);
    expect(agg.bucketHours).toEqual([1, 0, 0, 0, 0, 0, 2]);
    expect(agg.totalDurationSec).toBe(10800);
    expect(agg.avgDaily).toBe('0.4');
  });

  it('counts plays outside the window in totals but not in a day', () => {
    const agg = aggregateStats(
      [{ type: 'movie', ratingKey: '1', viewedAt: at(2, 1, 12), duration: 60 }],
      options,
    );
    expect(agg.totalPlays).toBe(1);
    expect(agg.totalDurationSec).toBe(60);
    expect(agg.bucketCounts.every((c) => c === 0)).toBe(true);
    expect(agg.hourBuckets[12]).toBe(1);
  });

  it('adds up weeks when the window is long', () => {
    const history = [
      { type: 'movie', ratingKey: '1', viewedAt: at(3, 10, 9), duration: 3600 },
      { type: 'movie', ratingKey: '2', viewedAt: at(3, 4, 0), duration: 3600 }, // first day of the week
      { type: 'movie', ratingKey: '3', viewedAt: at(3, 3, 23, 59), duration: 1800 }, // the week before
    ];
    const agg = aggregateStats(history, { ...options, days: 91 });
    expect(agg.bucketUnit).toBe('week');
    expect(agg.bucketCounts).toHaveLength(13);
    expect(agg.bucketCounts.slice(-2)).toEqual([1, 2]);
    expect(agg.bucketHours.slice(-2)).toEqual([0.5, 2]);
  });

  it('groups episodes by show and ranks titles by plays', () => {
    const history = [
      {
        type: 'episode',
        ratingKey: 'e1',
        grandparentRatingKey: 's1',
        grandparentTitle: 'Show A',
        title: 'Ep 1',
      },
      {
        type: 'episode',
        ratingKey: 'e2',
        grandparentRatingKey: 's1',
        grandparentTitle: 'Show A',
        title: 'Ep 2',
      },
      {
        type: 'episode',
        ratingKey: 'e3',
        grandparentRatingKey: 's1',
        grandparentTitle: 'Show A',
        title: 'Ep 3',
      },
      { type: 'movie', ratingKey: 'm1', title: 'Movie B' },
      { type: 'movie', ratingKey: 'm1', title: 'Movie B' },
      { type: 'track', ratingKey: 't1', title: 'Song C' },
    ];
    const agg = aggregateStats(history, options);
    expect(agg.uniqueTitles).toBe(3);
    expect(agg.topTitles).toEqual([
      { title: 'Show A', type: 'episode', plays: 3 },
      { title: 'Movie B', type: 'movie', plays: 2 },
      { title: 'Song C', type: 'track', plays: 1 },
    ]);
    expect(agg.contentType).toEqual({ movie: 2, episode: 3, track: 1, other: 0 });
  });

  it('keeps the ten most played titles', () => {
    const history = Array.from({ length: 15 }, (_, i) => ({
      type: 'movie',
      ratingKey: String(i),
      title: `M${i}`,
    }));
    expect(aggregateStats(history, options).topTitles).toHaveLength(10);
  });

  it('classifies the play method from transcodeDecision', () => {
    const history = [
      { transcodeDecision: 'transcode' },
      { transcodeDecision: 'Transcode' },
      { transcodeDecision: 'copy' },
      { transcodeDecision: 'directstream' },
      { transcodeDecision: 'directplay' },
      {},
    ];
    expect(aggregateStats(history, options).playMethod).toEqual({
      direct: 2,
      stream: 2,
      transcode: 2,
    });
  });

  it('ranks users and platforms through the injected lookups', () => {
    const history = [
      { user: 'alice', platform: 'iOS', duration: 100 },
      { user: 'bob', platform: 'Roku', duration: 50 },
      { user: 'alice', platform: 'iOS', duration: 100 },
      { user: 'alice', platform: 'Android', duration: 100 },
    ];
    const agg = aggregateStats(history, options);
    expect(agg.uniqueUsers).toBe(2);
    expect(agg.topUsers).toEqual([
      ['alice', { plays: 3, durationSec: 300 }],
      ['bob', { plays: 1, durationSec: 50 }],
    ]);
    expect(agg.topPlatforms[0]).toEqual(['iOS', 2]);
    expect(agg.topPlatforms).toHaveLength(3);
  });

  it('does not change its input', () => {
    const history = [{ type: 'movie', ratingKey: '1', viewedAt: at(3, 10, 9), duration: 60 }];
    const copy = structuredClone(history);
    aggregateStats(history, options);
    expect(history).toEqual(copy);
  });
});

describe('lookups', () => {
  it('itemDurationSec prefers the row, then the cache, then a typical length', async () => {
    const { itemDurationSec } = await import('../../src/js/statsAggregate.js');
    expect(itemDurationSec({ duration: 5_400_000 }, {})).toBe(5400);
    expect(itemDurationSec({ duration: 1800 }, {})).toBe(1800);
    expect(itemDurationSec({ ratingKey: '7' }, { 7: 123 })).toBe(123);
    expect(itemDurationSec({ ratingKey: '7', type: 'movie' }, { 7: null })).toBe(6000);
    expect(itemDurationSec({ type: 'episode' }, {})).toBe(2400);
    expect(itemDurationSec({ type: 'track' }, {})).toBe(210);
    expect(itemDurationSec({}, {})).toBe(1800);
    expect(itemDurationSec(null, {})).toBe(0);
  });

  it('accountNameFor maps IDs to names', async () => {
    const { accountNameFor } = await import('../../src/js/statsAggregate.js');
    const map = { 1: 'owner', 2: 'alice' };
    expect(accountNameFor({ accountID: 2 }, map, 'owner')).toBe('alice');
    expect(accountNameFor({ accountID: 9 }, map, 'owner')).toBe('Account 9');
    expect(accountNameFor({}, map, 'owner')).toBe('owner');
    expect(accountNameFor({}, map, null)).toBe('Unknown');
  });

  it('platformFor uses the device list, then the row', async () => {
    const { platformFor } = await import('../../src/js/statsAggregate.js');
    const devices = { 11: { platform: 'Samsung TV' }, 12: {} };
    expect(platformFor({ deviceID: 11 }, devices)).toBe('Samsung TV');
    expect(platformFor({ deviceID: 12 }, devices)).toBe('Unknown');
    expect(platformFor({ deviceID: 99, platform: 'android' }, devices)).toBe('Android');
  });
});
