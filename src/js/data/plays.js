// ── PLAYS ─────────────────────────────────────────────────────────────────────
// The server's watch history, as the Stats and History tabs load it: through
// the browser's store, so only what isn't there yet is downloaded.
//
// Every answer that holds the newest play is compared with the one before. When
// they differ, 'newPlays' tells everyone who shows plays (see events.js).

import { state } from '../state.js';
import { emit } from '../events.js';
import { getServerMachineId } from '../plex/api.js';
import { serverGet } from '../plex/http.js';
import * as historyStore from './historyStore.js';
import { loadHistoryWindow } from './statsHistory.js';

/** The newest play and how many there are, as last seen; '' before the first answer. */
let lastSeen = '';

function compareNewest({ records, total }) {
  const seen = `${total}/${records[0]?.viewedAt ?? ''}`;
  const isNew = lastSeen !== '' && lastSeen !== seen;
  lastSeen = seen;
  if (isNew) emit('newPlays');
}

/**
 * Ask for the newest play only: cheap enough to do often.
 * @returns {Promise<boolean>} Whether the server answered.
 */
export async function checkForNewPlays() {
  if (state.connectionStatus !== 'connected') return false;
  try {
    await fetchPlaysPage(0, 1);
    return true;
  } catch (err) {
    console.warn('[PlexBoard] Could not look for new plays:', err);
    return false;
  }
}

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
  const page = {
    records: mc.Metadata || [],
    total: parseInt(mc.totalSize || mc.size || 0, 10),
  };
  if (start === 0 && !accountID) compareNewest(page);
  return page;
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
