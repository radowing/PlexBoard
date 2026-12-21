import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as store from '../../src/js/historyStore.js';
import { loadHistoryWindow, fetchHistorySince } from '../../src/js/statsHistory.js';

const NOW = 1_800_000_000;
const DAY = 86400;
const CUTOFF = NOW - 30 * DAY;

/** A fake server holding `rows` (newest first), counting the pages asked for. */
function fakeServer(rows) {
  const server = {
    rows,
    pages: 0,
    fetchPage: async (start, size) => {
      server.pages++;
      const sorted = [...server.rows].sort((a, b) => b.viewedAt - a.viewedAt);
      return { records: sorted.slice(start, start + size), total: sorted.length };
    },
  };
  return server;
}

const play = (n, viewedAt) => ({ historyKey: `/h/${n}`, ratingKey: String(n), viewedAt });

/** n plays one hour apart, the newest `ageHours` hours ago. */
const plays = (count, firstN = 1, ageHours = 1) =>
  Array.from({ length: count }, (_, i) => play(firstN + i, NOW - (ageHours + i) * 3600));

let serverKey;
beforeEach(() => {
  serverKey = `server-${Math.random()}`;
});

describe('fetchHistorySince', () => {
  it('stops paging once it passes the start of the window', async () => {
    const server = fakeServer(plays(2000)); // 2000 hours ≈ 83 days
    const rows = await fetchHistorySince(CUTOFF, server.fetchPage);
    expect(rows).toHaveLength(30 * 24); // 1 h to 720 h old
    expect(rows.every((r) => r.viewedAt >= CUTOFF)).toBe(true);
    expect(server.pages).toBe(2); // 500 + 500 rows reach past 30 days
  });

  it('handles an empty history', async () => {
    expect(await fetchHistorySince(CUTOFF, fakeServer([]).fetchPage)).toEqual([]);
  });
});

describe('loadHistoryWindow', () => {
  it('downloads the window the first time, then only new plays', async () => {
    const server = fakeServer(plays(100));
    const first = await loadHistoryWindow({
      serverKey,
      cutoffSec: CUTOFF,
      fetchPage: server.fetchPage,
      store,
    });
    expect(first.rows).toHaveLength(100);
    expect(first.downloaded).toBe(100);
    expect(first.fromCache).toBe(false);

    // Two new plays arrive.
    server.rows = [play(1001, NOW - 60), play(1002, NOW - 30), ...server.rows];
    const second = await loadHistoryWindow({
      serverKey,
      cutoffSec: CUTOFF,
      fetchPage: server.fetchPage,
      store,
    });
    expect(second.rows).toHaveLength(102);
    expect(second.rows[0].historyKey).toBe('/h/1002'); // newest first
    expect(second.downloaded).toBe(3); // the two new plays + the newest stored one again
    expect(second.fromCache).toBe(true);
  });

  it('stores no duplicates when plays are downloaded twice', async () => {
    const server = fakeServer(plays(10));
    await loadHistoryWindow({ serverKey, cutoffSec: CUTOFF, fetchPage: server.fetchPage, store });
    await loadHistoryWindow({ serverKey, cutoffSec: CUTOFF, fetchPage: server.fetchPage, store });
    expect(await store.readHistory(serverKey, 0)).toHaveLength(10);
  });

  it('forgets plays that have left the window', async () => {
    const server = fakeServer(plays(5));
    await loadHistoryWindow({ serverKey, cutoffSec: CUTOFF, fetchPage: server.fetchPage, store });
    // A day later, the cutoff moves past the oldest two plays.
    const later = NOW - 3 * 3600;
    const result = await loadHistoryWindow({
      serverKey,
      cutoffSec: later,
      fetchPage: server.fetchPage,
      store,
    });
    expect(result.rows.map((r) => r.historyKey)).toEqual(['/h/1', '/h/2', '/h/3']);
    expect(await store.readHistory(serverKey, 0)).toHaveLength(3);
  });

  it('force downloads everything again, dropping plays deleted on the server', async () => {
    const server = fakeServer(plays(10));
    await loadHistoryWindow({ serverKey, cutoffSec: CUTOFF, fetchPage: server.fetchPage, store });
    server.rows = server.rows.filter((r) => r.historyKey !== '/h/5');

    const normal = await loadHistoryWindow({
      serverKey,
      cutoffSec: CUTOFF,
      fetchPage: server.fetchPage,
      store,
    });
    expect(normal.rows).toHaveLength(10); // still cached

    const forced = await loadHistoryWindow({
      serverKey,
      cutoffSec: CUTOFF,
      force: true,
      fetchPage: server.fetchPage,
      store,
    });
    expect(forced.rows).toHaveLength(9);
    expect(forced.fromCache).toBe(false);
  });

  it('keeps servers apart', async () => {
    await loadHistoryWindow({
      serverKey: 'a',
      cutoffSec: CUTOFF,
      fetchPage: fakeServer(plays(3)).fetchPage,
      store,
    });
    await loadHistoryWindow({
      serverKey: 'b',
      cutoffSec: CUTOFF,
      fetchPage: fakeServer(plays(5, 100)).fetchPage,
      store,
    });
    expect(await store.readHistory('a', 0)).toHaveLength(3);
    expect(await store.readHistory('b', 0)).toHaveLength(5);
  });

  it('works without a store or a server key', async () => {
    const server = fakeServer(plays(4));
    const noStore = await loadHistoryWindow({
      serverKey,
      cutoffSec: CUTOFF,
      fetchPage: server.fetchPage,
      store: null,
    });
    expect(noStore.rows).toHaveLength(4);
    const noKey = await loadHistoryWindow({
      serverKey: null,
      cutoffSec: CUTOFF,
      fetchPage: server.fetchPage,
      store,
    });
    expect(noKey.rows).toHaveLength(4);
  });

  it('downloads the whole window when saving to the store fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const server = fakeServer(plays(6));
    await loadHistoryWindow({ serverKey, cutoffSec: CUTOFF, fetchPage: server.fetchPage, store });

    const broken = { ...store, saveHistory: () => Promise.reject(new Error('QuotaExceededError')) };
    const result = await loadHistoryWindow({
      serverKey,
      cutoffSec: CUTOFF,
      fetchPage: server.fetchPage,
      store: broken,
    });
    expect(result.rows).toHaveLength(6);
    expect(result.fromCache).toBe(false);
    warn.mockRestore();
  });
});
