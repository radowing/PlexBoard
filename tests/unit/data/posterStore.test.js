import { IDBFactory } from 'fake-indexeddb';
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** @type {typeof import('../../../src/js/data/posterStore.js')} */
let store;
beforeEach(async () => {
  globalThis.indexedDB = new IDBFactory();
  vi.resetModules();
  store = await import('../../../src/js/data/posterStore.js');
});

describe('poster store', () => {
  it('gives back what was stored', async () => {
    await store.savePoster('s|movie|Film', new Blob(['a'], { type: 'image/jpeg' }));
    expect(await (await store.readPoster('s|movie|Film')).text()).toBe('a');
    expect(await store.readPoster('s|movie|Other')).toBeNull();
    expect(await store.storedPosterIds()).toEqual(['s|movie|Film']);
  });

  it('drops the oldest when there are too many', async () => {
    for (const [now, id] of ['c', 'a', 'b'].entries()) {
      await store.savePoster(id, new Blob(['x']), { now, most: 2 });
    }
    expect(await store.storedPosterIds()).toEqual(['a', 'b']);
  });
});
