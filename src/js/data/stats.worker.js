// ── STATS WORKER ──────────────────────────────────────────────────────────────
// Runs aggregateStats() off the main thread. The page sends the history and
// the lookup tables; functions can't cross into a worker, so they're rebuilt
// here from statsAggregate.js.

import {
  aggregateStats,
  itemDurationSec,
  knownDurationSec,
  accountNameFor,
  deviceNameFor,
  platformFor,
} from './statsAggregate.js';

self.onmessage = ({ data }) => {
  const { id, history, previous, days, now, durationCache, typical } = data;
  const { accountsMap, ownerName, devicesMap, byDevice } = data;
  try {
    const result = aggregateStats(history, {
      days,
      now: new Date(now),
      previous,
      getDuration: (r) => itemDurationSec(r, durationCache, typical),
      isEstimated: (r) => knownDurationSec(r, durationCache) === null,
      getUser: (r) => accountNameFor(r, accountsMap, ownerName),
      getPlatform: (r) => (byDevice ? deviceNameFor : platformFor)(r, devicesMap),
    });
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, error: String(err) });
  }
};
