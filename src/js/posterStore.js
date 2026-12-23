// ── POSTER STORE ──────────────────────────────────────────────────────────────
// Small copies of posters in IndexedDB, for titles that are deleted from the
// server later. In a database of their own, so that nothing about them can get
// in the way of the watch history.
//
// Everything here can fail (private browsing, storage full): callers catch.

const DB_NAME = 'plexboard-posters';
const STORE = 'posters'; // { id, image: Blob, savedAt }
const BY_AGE = 'byAge';

/** At about 5 KB each, some 10 MB. */
export const MOST_POSTERS = 2000;

/** @type {Promise<IDBDatabase>|null} */
let dbPromise = null;

const done = (request) =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

function openDb() {
  if (typeof indexedDB === 'undefined') return Promise.reject(new Error('No IndexedDB'));
  dbPromise ??= (async () => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex(BY_AGE, 'savedAt');
    };
    return done(request);
  })().catch((err) => {
    dbPromise = null;
    throw err;
  });
  return dbPromise;
}

const objects = async (mode) => (await openDb()).transaction(STORE, mode).objectStore(STORE);

/** The names of all stored posters. */
export const storedPosterIds = async () => done((await objects('readonly')).getAllKeys());

/** @returns {Promise<Blob|null>} */
export async function readPoster(id) {
  const entry = await done((await objects('readonly')).get(id));
  return entry?.image ?? null;
}

/** Store a poster, and drop the oldest beyond `most`. */
export async function savePoster(id, image, { now = Date.now(), most = MOST_POSTERS } = {}) {
  const store = await objects('readwrite');
  await done(store.put({ id, image, savedAt: now }));
  const tooMany = (await done(store.count())) - most;
  if (tooMany <= 0) return;
  for (const old of await done(store.index(BY_AGE).getAllKeys(null, tooMany))) store.delete(old);
}
