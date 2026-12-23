import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const ROW = { historyKey: '/h/1', ratingKey: '1', viewedAt: 1000 };

/** Open the database as the first version of the store made it. */
function openV1() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('plexboard', 1);
    request.onupgradeneeded = () => {
      const store = request.result.createObjectStore('history', { keyPath: 'id' });
      store.createIndex('byServerTime', ['serverKey', 'viewedAt']);
      store.put({ ...ROW, id: 's|/h/1', serverKey: 's' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** @type {typeof import('../../../src/js/data/historyStore.js')} */
let store;
beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  vi.resetModules();
  store = await import('../../../src/js/data/historyStore.js');
});

describe('history store', () => {
  it('knows how far back it is complete, and never forgets that by saving less', async () => {
    expect(await store.coveredSince('s')).toBe(Infinity);
    await store.saveHistory('s', [ROW], 500);
    await store.saveHistory('s', [], 900);
    expect(await store.coveredSince('s')).toBe(500);
    await store.saveHistory('s', [], 0);
    expect(await store.coveredSince('s')).toBe(0);
    expect(await store.coveredSince('other')).toBe(Infinity);

    await store.clearHistory('s');
    expect(await store.coveredSince('s')).toBe(Infinity);
    expect(await store.readHistory('s', 0)).toEqual([]);
  });

  it('upgrades the first version, whose reach is unknown', async () => {
    (await openV1()).close();
    expect(await store.readHistory('s', 0)).toEqual([ROW]);
    expect(await store.coveredSince('s')).toBe(Infinity);
  });

  it('fails instead of hanging while another tab holds the old version open', async () => {
    const oldTab = await openV1();
    await expect(store.coveredSince('s')).rejects.toThrow(/older/);
    oldTab.close();
    await vi.waitFor(async () => expect(await store.coveredSince('s')).toBe(Infinity));
  });
});
