// ── PLAYS ─────────────────────────────────────────────────────────────────────
// The server's watch history, as the Stats and History tabs load it: through
// the browser's store, so only what isn't there yet is downloaded.

import { state } from '../state.js';
import { getServerMachineId } from '../plex/api.js';
import { serverGet } from '../plex/http.js';
import * as historyStore from './historyStore.js';
import { loadHistoryWindow } from './statsHistory.js';

/**
 * One page of the server's watch history, newest first.
 * @param {number} start
 * @param {number} size
 * @param {string} [accountID] - Only this account's plays.
 * @returns {Promise<{ records: object[], total: number }>}
 */
export async function fetchPlaysPage(start, size, accountID) {
  const data = await serverGet('/status/sessions/history/all', {
    sort: 'viewedAt:desc',
    'X-Plex-Container-Start': start,
    'X-Plex-Container-Size': size,
    accountID,
  });
  const mc = data.MediaContainer;
  return {
    records: mc.Metadata || [],
    total: parseInt(mc.totalSize || mc.size || 0, 10),
  };
}

/**
 * Every play since a moment, newest first.
 * @param {number} sinceSec - Epoch seconds; 0 for the whole history.
 * @param {object} [options]
 * @param {boolean} [options.force] - Download all of it again.
 * @param {() => boolean} [options.isCancelled] - True once the result is no
 *   longer wanted: stops asking the server for more, and rejects.
 * @returns {Promise<{ rows: object[], downloaded: number, serverTotal: number }>}
 *   `serverTotal` counts the server's whole history.
 */
export async function loadPlays(sinceSec, { force = false, isCancelled = () => false } = {}) {
  let serverTotal = 0;
  const { rows, downloaded } = await loadHistoryWindow({
    serverKey: await getServerMachineId(),
    cutoffSec: sinceSec,
    force,
    // The demo's history is made up on every visit: don't keep it.
    store: state.demo ? null : historyStore,
    fetchPage: async (start, size) => {
      if (isCancelled()) throw new Error('No longer needed');
      const page = await fetchPlaysPage(start, size);
      serverTotal = page.total;
      return page;
    },
  });
  return { rows, downloaded, serverTotal };
}
