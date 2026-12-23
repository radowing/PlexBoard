// ── HISTORY STORE ─────────────────────────────────────────────────────────────
// Watch history kept in IndexedDB, so the Stats tab only downloads plays it
// hasn't seen. Rows are kept per server (by machineIdentifier), with how far
// back they are complete: a wider Stats range has to download older plays.
//
// Everything here can fail (private browsing, storage full, IndexedDB off):
// callers catch and fall back to downloading the whole window.

const DB_NAME = 'plexboard';
const DB_VERSION = 2;
const STORE = 'history';
const COVERAGE = 'coverage'; // { serverKey, sinceSec }: every play since then is stored
const BY_SERVER_TIME = 'byServerTime';

/** @type {Promise<IDBDatabase>|null} */
let dbPromise = null;

/** Wrap an IDBRequest in a promise. */
function done(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

/** Resolve when a transaction commits. */
function committed(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

/**
 * The database an open request yields. Another tab still running an older
 * PlexBoard can hold the upgrade up: fail then, rather than wait for that tab.
 * @param {IDBOpenDBRequest} request
 * @returns {Promise<IDBDatabase>}
 */
function opened(request) {
  return new Promise((resolve, reject) => {
    let gaveUp = false;
    request.onblocked = () => {
      gaveUp = true;
      reject(new Error('Another tab is using an older history cache'));
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (gaveUp) return db.close();
      // Don't hold up a later version's upgrade in turn.
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
  });
}

function openDb() {
  if (!dbPromise) {
    if (typeof indexedDB === 'undefined') return Promise.reject(new Error('No IndexedDB'));
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = ({ oldVersion }) => {
      const db = request.result;
      if (oldVersion < 1) {
        const store = db.createObjectStore(STORE, { keyPath: 'id' });
        store.createIndex(BY_SERVER_TIME, ['serverKey', 'viewedAt']);
      }
      if (oldVersion < 2) db.createObjectStore(COVERAGE, { keyPath: 'serverKey' });
    };
    dbPromise = opened(request).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

/** A key that identifies one play on one server. */
function rowId(serverKey, row) {
  const own = row.historyKey || `${row.viewedAt}:${row.ratingKey}:${row.accountID}`;
  return `${serverKey}|${own}`;
}

/** Index range for a server's rows viewed between two times (inclusive). */
const timeRange = (serverKey, from, to) => IDBKeyRange.bound([serverKey, from], [serverKey, to]);

/**
 * The server's plays viewed at or after `sinceSec`, newest first.
 * @param {string} serverKey
 * @param {number} sinceSec
 * @returns {Promise<object[]>}
 */
export async function readHistory(serverKey, sinceSec) {
  const db = await openDb();
  const index = db.transaction(STORE).objectStore(STORE).index(BY_SERVER_TIME);
  const stored = await done(index.getAll(timeRange(serverKey, sinceSec, Infinity)));
  return stored.reverse().map(({ id: _id, serverKey: _key, ...row }) => row);
}

/**
 * When the newest stored play was viewed, or 0 when nothing is stored.
 * @param {string} serverKey
 */
export async function newestViewedAt(serverKey) {
  const db = await openDb();
  const index = db.transaction(STORE).objectStore(STORE).index(BY_SERVER_TIME);
  const cursor = await done(index.openCursor(timeRange(serverKey, 0, Infinity), 'prev'));
  return cursor ? cursor.value.viewedAt : 0;
}

/**
 * How far back the server's stored plays are complete, in epoch seconds, or
 * Infinity when that isn't known (nothing stored yet).
 * @param {string} serverKey
 */
export async function coveredSince(serverKey) {
  const db = await openDb();
  const entry = await done(db.transaction(COVERAGE).objectStore(COVERAGE).get(serverKey));
  return entry ? entry.sinceSec : Infinity;
}

/**
 * Store plays, and that every play since `sinceSec` is now stored, in one
 * transaction: either all of it happens or none does. Never narrows what was
 * already covered.
 * @param {string} serverKey
 * @param {object[]} rows - All plays since `sinceSec`, from /status/sessions/history/all
 * @param {number} sinceSec
 */
export async function saveHistory(serverKey, rows, sinceSec) {
  const db = await openDb();
  const tx = db.transaction([STORE, COVERAGE], 'readwrite');
  const finished = committed(tx); // listen first: an empty transaction commits at once
  const store = tx.objectStore(STORE);
  for (const row of rows) {
    if (row.viewedAt) store.put({ ...row, id: rowId(serverKey, row), serverKey });
  }
  const coverage = tx.objectStore(COVERAGE);
  const known = await done(coverage.get(serverKey));
  coverage.put({ serverKey, sinceSec: Math.min(sinceSec, known?.sinceSec ?? Infinity) });
  await finished;
}

/**
 * Forget every stored play for a server.
 * @param {string} serverKey
 */
export async function clearHistory(serverKey) {
  const db = await openDb();
  const tx = db.transaction([STORE, COVERAGE], 'readwrite');
  const finished = committed(tx);
  tx.objectStore(COVERAGE).delete(serverKey);
  const store = tx.objectStore(STORE);
  const keys = await done(
    store.index(BY_SERVER_TIME).getAllKeys(timeRange(serverKey, 0, Infinity)),
  );
  for (const key of keys) store.delete(key);
  await finished;
}
