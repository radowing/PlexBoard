import { describe, it, expect } from 'vitest';
import {
  STATS_RANGES,
  bucketUnitFor,
  buildBuckets,
  isStatsRange,
  previousPeriod,
  rangeDays,
  rangeStartSec,
  todayAndYesterday,
} from '../../../src/js/data/statsRanges.js';

// Tests run with TZ=America/New_York (see vitest.config.js).
const NOW = new Date(2026, 2, 10, 12, 0, 0); // 10 March 2026, noon local
const sec = (...args) => new Date(...args).getTime() / 1000;

describe('ranges', () => {
  it('start at local midnight on their first day', () => {
    expect(rangeStartSec('week', NOW)).toBe(sec(2026, 2, 4));
    // Across the clock change of 8 March.
    expect(rangeStartSec('month', NOW)).toBe(sec(2026, 1, 9));
    expect(rangeStartSec('all', NOW)).toBe(0);
  });

  it('are as long as their first day says', () => {
    for (const [range, { days }] of Object.entries(STATS_RANGES)) {
      if (days === null) continue;
      expect(rangeDays('all', [{ viewedAt: rangeStartSec(range, NOW) }], NOW)).toBe(days);
    }
  });

  it('all time runs from the day of the oldest play', () => {
    const history = [{ viewedAt: sec(2026, 2, 10, 9) }, { viewedAt: sec(2026, 2, 7, 23, 59) }];
    expect(rangeDays('all', history, NOW)).toBe(4);
    expect(rangeDays('all', [], NOW)).toBe(30);
  });

  it('compare with a period as long, cut at the same time of day', () => {
    expect(previousPeriod('week', NOW)).toEqual({
      fromSec: sec(2026, 1, 25),
      toSec: sec(2026, 2, 3, 12), // noon, though the clocks changed in between
    });
    expect(previousPeriod('all', NOW)).toBeNull();
  });

  it('today is compared with yesterday until the same time', () => {
    // The day after the clocks changed.
    expect(todayAndYesterday(new Date(2026, 2, 9, 12))).toEqual({
      startSec: sec(2026, 2, 9),
      yesterday: { fromSec: sec(2026, 2, 8), toSec: sec(2026, 2, 8, 12) },
    });
  });

  it('only known names count as ranges', () => {
    expect(isStatsRange('year')).toBe(true);
    for (const bad of [null, '', 'decade', 'toString']) expect(isStatsRange(bad)).toBe(false);
  });
});

describe('buildBuckets', () => {
  it('uses days, then weeks, then months', () => {
    expect([7, 30, 91, 182, 364, 401].map(bucketUnitFor)).toEqual([
      'day',
      'day',
      'week',
      'week',
      'week',
      'month',
    ]);
  });

  it('cuts the week-based ranges into full weeks that end today', () => {
    for (const range of ['quarter', 'half', 'year']) {
      const { days } = STATS_RANGES[range];
      const { buckets, bucketOfDay } = buildBuckets(days, NOW);
      expect(buckets).toHaveLength(days / 7);
      expect(buckets.at(-1).key).toBe('2026-03-04');
      const sizes = buckets.map(() => 0);
      for (const i of bucketOfDay.values()) sizes[i]++;
      expect(new Set(sizes)).toEqual(new Set([7]));
    }
  });

  it('uses calendar months for a long history', () => {
    const { buckets, bucketOfDay } = buildBuckets(500, NOW);
    expect(buckets[0].key).toBe('2024-10-27'); // starts mid-month
    expect(buckets.slice(1, 3).map((b) => b.key)).toEqual(['2024-11-01', '2024-12-01']);
    expect(buckets.at(-1).key).toBe('2026-03-01');
    expect(bucketOfDay.size).toBe(500);
    expect(bucketOfDay.get('2026-03-10')).toBe(buckets.length - 1);
  });

  it('names a week by its first and last day', () => {
    const { title } = buildBuckets(91, NOW).buckets.at(-1);
    expect(title).toMatch(/4/);
    expect(title).toMatch(/10/);
    expect(title).toMatch(/2026/);
  });
});
