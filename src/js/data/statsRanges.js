// ── STATS RANGES ──────────────────────────────────────────────────────────────
// The time ranges the Stats tab offers, and how each is cut into chart buckets.
// Pure: no DOM, no network, no shared state.
//
// A range is a number of local calendar days ending today, so the charts add up
// to the totals. The longer ones are whole weeks: every weekly bar covers seven
// days, and none looks low only because it was cut short.

import { localDateKey } from '../utils.js';

/**
 * @typedef {'day'|'week'|'month'} BucketUnit
 * @typedef {{ key: string, label: string, title: string }} Bucket
 */

/** `days: null` means everything the server remembers. */
export const STATS_RANGES = {
  week: { days: 7, description: 'last 7 days' },
  month: { days: 30, description: 'last 30 days' },
  quarter: { days: 13 * 7, description: 'last 3 months' },
  half: { days: 26 * 7, description: 'last 6 months' },
  year: { days: 52 * 7, description: 'last 52 weeks' },
  all: { days: null, description: 'all time' },
};

export const DEFAULT_STATS_RANGE = 'month';

/** @param {any} key */
export const isStatsRange = (key) => Object.hasOwn(STATS_RANGES, key);

/** Local midnight, `daysAgo` calendar days before `date`. */
function startOfDay(date, daysAgo = 0) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - daysAgo);
}

/**
 * First second of a range: local midnight on its first day, 0 for all time.
 * @param {string} range
 * @param {Date} now
 */
export function rangeStartSec(range, now) {
  const { days } = STATS_RANGES[range];
  return days === null ? 0 : startOfDay(now, days - 1).getTime() / 1000;
}

/**
 * The period before a range, to compare with: as long, and cut at the same time
 * of day as now, so a day that is still running isn't held against a full one.
 * @param {string} range
 * @param {Date} now
 * @returns {{ fromSec: number, toSec: number }|null} null for all time.
 */
export function previousPeriod(range, now) {
  const { days } = STATS_RANGES[range];
  return days === null ? null : daysBefore(days, now);
}

/**
 * Today, and yesterday until the same time of day.
 * @param {Date} now
 * @returns {{ startSec: number, yesterday: { fromSec: number, toSec: number } }}
 */
export const todayAndYesterday = (now) => ({
  startSec: startOfDay(now).getTime() / 1000,
  yesterday: daysBefore(1, now),
});

/** The `days` days before the last `days`, until the same time of day as now. */
function daysBefore(days, now) {
  const to = new Date(now);
  to.setDate(to.getDate() - days);
  return {
    fromSec: startOfDay(now, 2 * days - 1).getTime() / 1000,
    toSec: Math.floor(to.getTime() / 1000),
  };
}

/**
 * Length of a range in days. All time runs from the day of the oldest play.
 * @param {string} range
 * @param {object[]} history - Plays in the range, newest first.
 * @param {Date} now
 */
export function rangeDays(range, history, now) {
  const { days } = STATS_RANGES[range];
  if (days !== null) return days;
  const oldest = history.at(-1)?.viewedAt;
  if (!oldest) return STATS_RANGES[DEFAULT_STATS_RANGE].days;
  const elapsedMs = startOfDay(now) - startOfDay(new Date(oldest * 1000));
  // Rounded, because a day is 23 or 25 hours long when the clocks change.
  return Math.max(1, Math.round(elapsedMs / 86_400_000) + 1);
}

/**
 * How to group a window's days, so the charts stay readable.
 * @param {number} days
 * @returns {BucketUnit}
 */
export function bucketUnitFor(days) {
  if (days <= 45) return 'day';
  if (days <= 400) return 'week';
  return 'month';
}

/**
 * Cut the `days` days ending today into chart buckets, oldest first. Weeks end
 * today rather than on a fixed weekday; months are calendar months.
 * @param {number} days
 * @param {Date} now
 * @returns {{ unit: BucketUnit, buckets: Bucket[], bucketOfDay: Map<string, number> }}
 *   `bucketOfDay` maps each day of the window (localDateKey) to its bucket.
 */
export function buildBuckets(days, now) {
  const unit = bucketUnitFor(days);
  const dayFormat = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
  const fullFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
  const monthFormat = new Intl.DateTimeFormat(undefined, { month: 'short', year: 'numeric' });

  const buckets = [];
  const bucketOfDay = new Map();
  let group = null;

  for (let daysAgo = days - 1; daysAgo >= 0; daysAgo--) {
    const day = startOfDay(now, daysAgo);
    const dayKey = localDateKey(day);
    const dayGroup =
      unit === 'day' ? dayKey : unit === 'week' ? Math.floor(daysAgo / 7) : dayKey.slice(0, 7);

    if (dayGroup !== group) {
      group = dayGroup;
      if (unit === 'month') {
        const month = monthFormat.format(day);
        buckets.push({ key: dayKey, label: month, title: month });
      } else {
        const lastDay = startOfDay(now, unit === 'week' ? daysAgo - (daysAgo % 7) : daysAgo);
        const title =
          unit === 'week' ? fullFormat.formatRange(day, lastDay) : fullFormat.format(day);
        buckets.push({ key: dayKey, label: dayFormat.format(day), title });
      }
    }
    bucketOfDay.set(dayKey, buckets.length - 1);
  }
  return { unit, buckets, bucketOfDay };
}
