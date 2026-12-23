// ── STATS COMPUTE ─────────────────────────────────────────────────────────────
// Aggregate in a Web Worker (stats.worker.js) so a long history doesn't block
// the page; fall back to the main thread when workers are unavailable.

import {
  aggregateStats,
  itemDurationSec,
  knownDurationSec,
  accountNameFor,
  deviceNameFor,
  platformFor,
} from './statsAggregate.js';

/** @type {Worker|null|undefined} undefined = not tried yet, null = unavailable */
let worker;
let nextId = 0;
const pending = new Map();

function getWorker() {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(new URL('./stats.worker.js', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }) => {
      const p = pending.get(data.id);
      if (!p) return;
      pending.delete(data.id);
      if (data.error) p.reject(new Error(data.error));
      else p.resolve(data.result);
    };
    worker.onerror = (e) => {
      // The worker failed to load or crashed: finish what's waiting on this thread.
      console.warn('Stats worker failed; aggregating on the main thread.', e.message);
      worker = null;
      for (const p of pending.values()) p.fallback();
      pending.clear();
    };
  } catch (err) {
    console.warn('Stats worker unavailable:', err);
    worker = null;
  }
  return worker;
}

/**
 * @param {object[]} history
 * @param {object} input
 * @param {number} input.days
 * @param {number} input.now - Epoch ms
 * @param {object[]|null} input.previous - Plays of the period before
 * @param {Record<string, number|null>} input.durationCache
 * @param {import('./titles.js').TypicalLengths} input.typical
 * @param {Record<string, string>} input.accountsMap
 * @param {string|null} input.ownerName
 * @param {Record<string, object>} input.devicesMap
 * @param {boolean} [input.byDevice] - Count devices in place of platforms
 */
export function computeStats(history, input) {
  const onMainThread = () =>
    aggregateStats(history, {
      days: input.days,
      now: new Date(input.now),
      previous: input.previous,
      getDuration: (r) => itemDurationSec(r, input.durationCache, input.typical),
      isEstimated: (r) => knownDurationSec(r, input.durationCache) === null,
      getUser: (r) => accountNameFor(r, input.accountsMap, input.ownerName),
      getPlatform: (r) => (input.byDevice ? deviceNameFor : platformFor)(r, input.devicesMap),
    });

  const w = getWorker();
  if (!w) return Promise.resolve(onMainThread());

  return new Promise((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject, fallback: () => resolve(onMainThread()) });
    w.postMessage({ id, history, ...input });
  });
}
