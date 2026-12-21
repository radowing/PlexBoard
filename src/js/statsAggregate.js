// ── STATS AGGREGATION ─────────────────────────────────────────────────────────
// Turns a list of Plex history rows into the numbers the Stats tab shows.
// Pure: no DOM, no network, no shared state. Everything that depends on the
// app (durations, account names, device platforms) is passed in, so this can
// be unit-tested and later moved into a Web Worker unchanged.

import { localDateKey, normalizePlatform } from './utils.js';

// ── Lookups ───────────────────────────────────────────────────────────────────
// Pure versions of the per-row lookups, taking their tables as arguments, so
// the aggregation can run in a Web Worker (see stats.worker.js).

/**
 * Seconds watched for a history row: its own duration, else the metadata
 * cache, else a typical length for its type.
 * @param {object} item
 * @param {Record<string, number|null>} durationCache - ratingKey -> seconds
 */
export function itemDurationSec(item, durationCache) {
  if (!item) return 0;
  if (item.duration && item.duration > 0) {
    return item.duration > 100000 ? Math.floor(item.duration / 1000) : Math.floor(item.duration);
  }
  const cached = item.ratingKey ? durationCache[item.ratingKey] : undefined;
  if (cached !== undefined && cached !== null) return cached;
  if (item.type === 'movie') return 6000;
  if (item.type === 'episode') return 2400;
  if (item.type === 'track') return 210;
  return 1800;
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

/**
 * @typedef {object} AggregateOptions
 * @property {number} days - Length of the window, in days, ending today.
 * @property {Date} [now] - "Today"; defaults to the current time.
 * @property {(row: object) => number} getDuration - Seconds watched for a row.
 * @property {(row: object) => string} getUser - Display name of the row's account.
 * @property {(row: object) => string} getPlatform - Platform label for the row's device.
 */

/**
 * Aggregate history rows for the Stats tab.
 * Rows are expected to be inside the window already; plays on days outside it
 * still count towards totals but are not put in a day bucket.
 * Days are local calendar days (see localDateKey), oldest first.
 *
 * @param {object[]} history - Plex history rows (`/status/sessions/history/all`).
 * @param {AggregateOptions} options
 */
export function aggregateStats(
  history,
  { days, now = new Date(), getDuration, getUser, getPlatform },
) {
  let totalDurationSec = 0;

  const userPlays = {}; // { username: { plays, durationSec } }
  const titlePlays = {}; // { titleKey: { title, type, plays } }
  const contentType = { movie: 0, episode: 0, track: 0, other: 0 };
  const playMethod = { direct: 0, stream: 0, transcode: 0 };
  const dayBuckets = new Map(); // 'YYYY-MM-DD' -> { count, durationSec }, oldest first
  const hourBuckets = new Array(24).fill(0);
  const platformCounts = {}; // { platform: count }
  const uniqueTitles = new Set();

  const dayLabels = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(d.getDate() - i);
    dayLabels.push(d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
    dayBuckets.set(localDateKey(d), { count: 0, durationSec: 0 });
  }

  for (const r of history) {
    const durSec = getDuration(r);
    totalDurationSec += durSec;

    // ── User ──
    const user = getUser(r);
    if (!userPlays[user]) userPlays[user] = { plays: 0, durationSec: 0 };
    userPlays[user].plays++;
    userPlays[user].durationSec += durSec;

    // ── Title (episodes are grouped by show) ──
    let titleKey = r.ratingKey || r.title || 'unknown';
    let displayTitle = r.title || 'Unknown';
    if (r.type === 'episode') {
      displayTitle = r.grandparentTitle || displayTitle;
      titleKey = r.grandparentRatingKey || r.grandparentTitle || titleKey;
    }
    if (!titlePlays[titleKey]) {
      titlePlays[titleKey] = { title: displayTitle, type: r.type || 'other', plays: 0 };
    }
    titlePlays[titleKey].plays++;
    uniqueTitles.add(titleKey);

    // ── Content type ──
    if (r.type === 'movie') contentType.movie++;
    else if (r.type === 'episode') contentType.episode++;
    else if (r.type === 'track') contentType.track++;
    else contentType.other++;

    // ── Play method ──
    const td = (r.transcodeDecision || '').toLowerCase();
    if (td === 'transcode') playMethod.transcode++;
    else if (td === 'copy' || td === 'directstream') playMethod.stream++;
    else playMethod.direct++;

    // ── Platform ──
    const plat = getPlatform(r);
    platformCounts[plat] = (platformCounts[plat] || 0) + 1;

    // ── Time buckets ──
    if (r.viewedAt) {
      const viewed = new Date(r.viewedAt * 1000);
      const bucket = dayBuckets.get(localDateKey(viewed));
      if (bucket) {
        bucket.count++;
        bucket.durationSec += durSec;
      }
      hourBuckets[viewed.getHours()]++;
    }
  }

  const dayCounts = [];
  const hoursPerDay = [];
  for (const { count, durationSec } of dayBuckets.values()) {
    dayCounts.push(count);
    hoursPerDay.push(parseFloat((durationSec / 3600).toFixed(1)));
  }

  const totalPlays = history.length;

  return {
    totalPlays,
    totalDurationSec,
    uniqueUsers: Object.keys(userPlays).length,
    uniqueTitles: uniqueTitles.size,
    avgDaily: days > 0 ? (totalPlays / days).toFixed(1) : '0',
    dayKeys: [...dayBuckets.keys()],
    dayLabels,
    dayCounts,
    hoursPerDay,
    hourBuckets,
    contentType,
    playMethod,
    topUsers: Object.entries(userPlays)
      .sort((a, b) => b[1].plays - a[1].plays)
      .slice(0, 7),
    topTitles: Object.values(titlePlays)
      .sort((a, b) => b.plays - a.plays)
      .slice(0, 10),
    topPlatforms: Object.entries(platformCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6),
  };
}
