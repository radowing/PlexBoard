// ── STATS AGGREGATION ─────────────────────────────────────────────────────────
// Turns a list of Plex history rows into the numbers the Stats tab shows.
// Pure: no DOM, no network, no shared state. Everything that depends on the
// app (durations, account names, device platforms) is passed in, so this can
// be unit-tested and later moved into a Web Worker unchanged.

import { NO_LENGTHS, estimateSec } from './titles.js';
import { localDateKey, normalizePlatform } from '../utils.js';
import { buildBuckets } from './statsRanges.js';

// ── Lookups ───────────────────────────────────────────────────────────────────
// Pure versions of the per-row lookups, taking their tables as arguments, so
// the aggregation can run in a Web Worker (see stats.worker.js).

/**
 * The length Plex knows for a history row, in seconds: the row's own, else the
 * one in the metadata cache. Null when neither has it, as for deleted items.
 * @param {object} item
 * @param {Record<string, number|null>} durationCache - ratingKey -> seconds
 */
export function knownDurationSec(item, durationCache) {
  // Plex always gives milliseconds, for a 30-second track too.
  if (item.duration > 0) return Math.floor(item.duration / 1000);
  return (item.ratingKey ? durationCache[item.ratingKey] : null) ?? null;
}

/**
 * Seconds counted for a history row: its known length, else an estimate (see
 * titles.js). Plex doesn't say how much of it was watched.
 * @param {object} item
 * @param {Record<string, number|null>} durationCache - ratingKey -> seconds
 * @param {import('./titles.js').TypicalLengths} [typical]
 */
export function itemDurationSec(item, durationCache, typical = NO_LENGTHS) {
  if (!item) return 0;
  return knownDurationSec(item, durationCache) ?? estimateSec(item, typical);
}

/**
 * Display name for a history row's account.
 * @param {object} row
 * @param {Record<string, string>} accountsMap - account ID -> name
 * @param {string|null} ownerName - For rows without an accountID.
 */
export function accountNameFor(row, accountsMap, ownerName) {
  if (row.accountID !== undefined) {
    return accountsMap[String(row.accountID)] || `Account ${row.accountID}`;
  }
  return ownerName || 'Unknown';
}

/**
 * Device a history row was played on, by the name its owner gave it.
 * @param {object} row
 * @param {Record<string, { name: string }>} devicesMap - device ID -> device
 */
export const deviceNameFor = (row, devicesMap) =>
  devicesMap[row.deviceID]?.name || row.device || 'Unknown player';

/**
 * Platform label for a history row: from the server's device list when the
 * device is known, else from the row itself.
 * @param {object} row
 * @param {Record<string, { platform: string }>} devicesMap - device ID -> device
 */
export function platformFor(row, devicesMap) {
  const device = devicesMap[row.deviceID];
  if (device) return device.platform || 'Unknown';
  return normalizePlatform(row.platform, row.player, row.device);
}

// ── Aggregation ───────────────────────────────────────────────────────────────

/** The kinds of plays the Stats tab tells apart, in the order it shows them:
 * the gold one first, at the bottom of the bars. */
export const PLAY_TYPES = ['episode', 'movie', 'track', 'other'];

export const TYPE_LABELS = { episode: 'TV', movie: 'Movies', track: 'Music', other: 'Other' };

const typeOf = (row) => (PLAY_TYPES.includes(row.type) ? row.type : 'other');

/** What a play counts towards: its show for an episode, else the item itself. */
function titleOf(row) {
  if (row.type === 'episode') {
    return {
      key: row.grandparentRatingKey || row.grandparentTitle || row.ratingKey || 'unknown',
      title: row.grandparentTitle || row.title || 'Unknown',
    };
  }
  return { key: row.ratingKey || row.title || 'unknown', title: row.title || 'Unknown' };
}

/** Add a play to a tally of { name, plays, durationSec } by key. */
function count(tally, key, name, durationSec) {
  let entry = tally.get(key);
  if (!entry) tally.set(key, (entry = { name, plays: 0, durationSec: 0 }));
  entry.plays++;
  entry.durationSec += durationSec;
}

/** The entries with the most plays, then the most time. */
const top = (tally, n) =>
  [...tally.values()]
    .sort((a, b) => b.plays - a.plays || b.durationSec - a.durationSec)
    .slice(0, n);

/** The headline numbers of some plays. */
function totalsOf(rows, { getDuration, getUser, isEstimated }) {
  let durationSec = 0;
  let estimatedSec = 0;
  const users = new Set();
  const titles = new Set();
  for (const r of rows) {
    const sec = getDuration(r);
    durationSec += sec;
    if (isEstimated(r)) estimatedSec += sec;
    users.add(getUser(r));
    titles.add(titleOf(r).key);
  }
  return { plays: rows.length, durationSec, estimatedSec, users: users.size, titles: titles.size };
}

/**
 * @typedef {object} AggregateOptions
 * @property {number} days - Length of the window, in days, ending today.
 * @property {Date} [now] - "Today"; defaults to the current time.
 * @property {object[]|null} [previous] - Plays of the period before, to compare with.
 * @property {(row: object) => number} getDuration - Seconds watched for a row.
 * @property {(row: object) => boolean} [isEstimated] - Whether that is a typical length.
 * @property {(row: object) => string} getUser - Display name of the row's account.
 * @property {(row: object) => string} getPlatform - Platform label for the row's device.
 */

/**
 * Aggregate history rows for the Stats tab.
 * Rows are expected to be inside the window already; plays on days outside it
 * still count towards totals but are not put in a chart bucket.
 * Buckets are days, weeks or months, depending on the length of the window (see
 * buildBuckets), oldest first. Days are local calendar days (see localDateKey).
 *
 * @param {object[]} history - Plex history rows (`/status/sessions/history/all`).
 * @param {AggregateOptions} options
 */
export function aggregateStats(
  history,
  {
    days,
    now = new Date(),
    previous = null,
    getDuration,
    isEstimated = () => false,
    getUser,
    getPlatform,
  },
) {
  const { unit, buckets, bucketOfDay } = buildBuckets(days, now);
  const byType = Object.fromEntries(
    PLAY_TYPES.map((type) => [
      type,
      {
        plays: 0,
        durationSec: 0,
        bucketPlays: buckets.map(() => 0),
        bucketSeconds: buckets.map(() => 0),
      },
    ]),
  );
  const weekHours = Array.from({ length: 7 }, () => new Array(24).fill(0)); // [Sunday = 0][hour]

  const users = new Map();
  const platforms = new Map();
  const shows = new Map();
  const movies = new Map();
  const artists = new Map();

  for (const r of history) {
    const durSec = getDuration(r);
    const type = byType[typeOf(r)];
    type.plays++;
    type.durationSec += durSec;

    count(users, getUser(r), getUser(r), durSec);
    count(platforms, getPlatform(r), getPlatform(r), durSec);

    const { key, title } = titleOf(r);
    if (r.type === 'episode') count(shows, key, title, durSec);
    else if (r.type === 'movie') count(movies, key, title, durSec);
    else if (r.type === 'track') {
      const artist = r.grandparentTitle || title;
      count(artists, artist, artist, durSec);
    }

    if (r.viewedAt) {
      const viewed = new Date(r.viewedAt * 1000);
      const bucket = bucketOfDay.get(localDateKey(viewed));
      if (bucket !== undefined) {
        type.bucketPlays[bucket]++;
        type.bucketSeconds[bucket] += durSec;
      }
      weekHours[viewed.getDay()][viewed.getHours()]++;
    }
  }

  const lookups = { getDuration, getUser, isEstimated };
  const totals = totalsOf(history, lookups);
  return {
    totals,
    previousTotals: previous && totalsOf(previous, lookups),
    avgDaily: days > 0 ? (totals.plays / days).toFixed(1) : '0',
    bucketUnit: unit,
    buckets,
    byType,
    weekHours,
    topUsers: top(users, 6),
    topPlatforms: top(platforms, 6),
    topShows: top(shows, 5),
    topMovies: top(movies, 5),
    topArtists: top(artists, 5),
  };
}
