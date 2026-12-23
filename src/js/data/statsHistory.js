// ── STATS HISTORY SYNC ────────────────────────────────────────────────────────
// Brings the stored watch history up to date and returns the plays in the
// Stats window. Only plays newer than the newest stored one are downloaded,
// unless the window reaches further back than what is stored.
// The page fetcher and the store are passed in, so this is unit-testable.

const PAGE_SIZE = 500;

/**
 * @typedef {object} HistoryStoreApi
 * @property {(serverKey: string, sinceSec: number) => Promise<object[]>} readHistory
 * @property {(serverKey: string) => Promise<number>} newestViewedAt
 * @property {(serverKey: string) => Promise<number>} coveredSince
 * @property {(serverKey: string, rows: object[], sinceSec: number) => Promise<void>} saveHistory
 * @property {(serverKey: string) => Promise<void>} clearHistory
 */

/**
 * Download plays viewed at or after `sinceSec`, newest first.
 * @param {number} sinceSec
 * @param {(start: number, size: number) => Promise<{ records: object[], total: number }>} fetchPage
 */
export async function fetchHistorySince(sinceSec, fetchPage) {
  const rows = [];
  for (let start = 0; ;) {
    const { records, total } = await fetchPage(start, PAGE_SIZE);
    for (const r of records) {
      if (r.viewedAt && r.viewedAt >= sinceSec) rows.push(r);
    }
    if (records.length === 0) break;
    const oldest = records[records.length - 1];
    if (oldest.viewedAt && oldest.viewedAt < sinceSec) break;
    start += records.length;
    if (start >= total) break;
  }
  return rows;
}

/**
 * Return the plays viewed since `cutoffSec`, newest first.
 *
 * With a store that is complete back to the cutoff, downloads only plays at or
 * after the newest stored one, saves them and reads the window back. Otherwise
 * downloads the whole window and saves it. Older plays stay stored, so going
 * back to a longer window is quick. `force` empties the store first (the
 * Refresh button), which also drops plays that were deleted on the server.
 * Without a store, or when it fails, downloads the whole window.
 *
 * @param {object} options
 * @param {string|null} options.serverKey
 * @param {number} options.cutoffSec
 * @param {boolean} [options.force]
 * @param {(start: number, size: number) => Promise<{ records: object[], total: number }>} options.fetchPage
 * @param {HistoryStoreApi|null} [options.store]
 * @returns {Promise<{ rows: object[], downloaded: number, fromCache: boolean }>}
 */
export async function loadHistoryWindow({ serverKey, cutoffSec, force = false, fetchPage, store }) {
  let since = cutoffSec;
  let usable = Boolean(store && serverKey);

  if (usable) {
    try {
      if (force) await store.clearHistory(serverKey);
      const covered = await store.coveredSince(serverKey);
      // Start from the newest stored play even when it is older than the
      // cutoff: skipping ahead would leave a gap in what counts as covered.
      if (covered <= cutoffSec) {
        since = Math.max(covered, await store.newestViewedAt(serverKey));
      }
    } catch (err) {
      console.warn('History cache unavailable:', err);
      usable = false;
      since = cutoffSec;
    }
  }

  const fromCache = since !== cutoffSec;
  const fresh = await fetchHistorySince(since, fetchPage);

  if (usable) {
    try {
      await store.saveHistory(serverKey, fresh, since);
      const rows = await store.readHistory(serverKey, cutoffSec);
      return { rows, downloaded: fresh.length, fromCache };
    } catch (err) {
      console.warn('History cache failed; downloading the whole window:', err);
      if (fromCache) {
        const all = await fetchHistorySince(cutoffSec, fetchPage);
        return { rows: all, downloaded: fresh.length + all.length, fromCache: false };
      }
    }
  }
  return { rows: fresh, downloaded: fresh.length, fromCache: false };
}
