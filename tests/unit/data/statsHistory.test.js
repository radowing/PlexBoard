import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import * as store from '../../../src/js/data/historyStore.js';
import { loadHistoryWindow, fetchHistorySince } from '../../../src/js/data/statsHistory.js';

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

  /** Load the plays since `cutoffSec` through the store. */
  const load = (server, cutoffSec, more = {}) =>
    loadHistoryWindow({ serverKey, cutoffSec, fetchPage: server.fetchPage, store, ...more });

  it('downloads older plays when the window gets longer, and keeps them', async () => {
    const server = fakeServer(plays(2000)); // about 83 days
    await load(server, NOW - 7 * DAY);

    const longer = await load(server, NOW - 60 * DAY);
    expect(longer.rows).toHaveLength(60 * 24);
    expect(longer.fromCache).toBe(false);

    const shorter = await load(server, NOW - 7 * DAY);
    expect(shorter.rows).toHaveLength(7 * 24);
    expect(shorter.downloaded).toBe(1); // the newest stored one again

    const longerAgain = await load(server, NOW - 60 * DAY);
    expect(longerAgain.rows).toHaveLength(60 * 24);
    expect(longerAgain.downloaded).toBe(1);
  });

  it('all time holds every play, and later only downloads new ones', async () => {
    const server = fakeServer(plays(2000));
    expect((await load(server, 0)).rows).toHaveLength(2000);
    server.rows = [play(5000, NOW - 60), ...server.rows];
    const again = await load(server, 0);
    expect(again.rows).toHaveLength(2001);
    expect(again.downloaded).toBe(2);
  });

  it('leaves no gap when a short window follows a long time away', async () => {
    const all = plays(2000);
    const server = fakeServer(all.filter((r) => r.viewedAt < NOW - 20 * DAY));
    await load(server, NOW - 60 * DAY); // last visit, 20 days ago
    server.rows = all;

    expect((await load(server, NOW - 7 * DAY)).rows).toHaveLength(7 * 24);
    expect((await load(server, NOW - 60 * DAY)).rows).toHaveLength(60 * 24);
  });

  it('a load that was running while the store was emptied claims only what it has', async () => {
    const server = fakeServer(plays(2000));
    await load(server, NOW - 60 * DAY);
    await load(server, NOW - 60 * DAY, {
      fetchPage: async (...args) => {
        await store.clearHistory(serverKey); // Refresh, in another tab
        return server.fetchPage(...args);
      },
    });
    expect((await load(server, NOW - 60 * DAY)).rows).toHaveLength(60 * 24);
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
