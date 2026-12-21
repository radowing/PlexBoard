import { state, saveDurationCache } from './state.js';
import { normalizePlatform } from './utils.js';
import { parseCurrentAccountIds } from './currentAccounts.js';
import { itemDurationSec, accountNameFor } from './statsAggregate.js';
import { serverGet, plexTvRequest, PlexHttpError } from './http.js';

export async function fetchDevices() {
  if (state.connectionStatus !== 'connected') return;
  try {
    const data = await serverGet('/devices');
    const devices = data.MediaContainer?.Device || [];
    state.devicesMap = {};
    devices.forEach((d) => {
      if (d.id !== undefined) {
        state.devicesMap[d.id] = {
          name: d.name || 'Unknown Device',
          platform: normalizePlatform(d.platform, d.product, d.name),
        };
      }
    });
  } catch (err) {
    console.error('Failed to fetch devices:', err);
  }
}

/**
 * Fetch full metadata for one item and fill the duration, thumbnail and year
 * caches. Fields the item doesn't have, and items that no longer exist (404),
 * are cached as null, so they are not requested again on every load. Other
 * failures leave the caches alone, so the next load tries again.
 * The History prefetch and the Stats tab often ask for the same item at once;
 * the HTTP client shares one request between them.
 * @param {string} key - ratingKey
 */
async function fetchItemMetadata(key) {
  try {
    const data = await serverGet(`/library/metadata/${encodeURIComponent(key)}`, null, {
      retries: 1,
    });
    const metadata = data.MediaContainer?.Metadata?.[0];
    if (metadata) {
      // Cache thumb from full metadata (history endpoint omits these fields)
      const thumb =
        metadata.type === 'track'
          ? metadata.parentThumb || metadata.thumb || metadata.grandparentThumb
          : metadata.thumb || metadata.parentThumb || metadata.grandparentThumb;
      state.thumbCache[key] = thumb || null;
      state.yearCache[key] = metadata.year || null;
      if (metadata.duration) {
        const durMs = parseInt(metadata.duration);
        state.durationCache[key] = durMs > 100000 ? Math.floor(durMs / 1000) : Math.floor(durMs);
        return;
      }
    }
  } catch (err) {
    if (!(err instanceof PlexHttpError && err.status === 404)) {
      console.warn(`Failed to fetch metadata for ${key}:`, err);
      return;
    }
  }
  // Deleted or without a duration: remember, so it isn't requested again.
  state.durationCache[key] = null;
  if (state.thumbCache[key] === undefined) state.thumbCache[key] = null;
  if (state.yearCache[key] === undefined) state.yearCache[key] = null;
}

export async function fetchMissingDurations(ratingKeys, fetchMissingThumbs = false) {
  if (state.connectionStatus !== 'connected') return;
  const missingKeys = [...new Set(ratingKeys)].filter(
    (key) =>
      key &&
      (state.durationCache[key] === undefined ||
        (fetchMissingThumbs && state.thumbCache[key] === undefined) ||
        state.yearCache[key] === undefined),
  );
  if (missingKeys.length === 0) return;

  const batchSize = 10;
  for (let i = 0; i < missingKeys.length; i += batchSize) {
    const batch = missingKeys.slice(i, i + batchSize);
    await Promise.all(batch.map((key) => fetchItemMetadata(key)));
  }
  saveDurationCache();
}

/** Seconds watched for a history row (see itemDurationSec). */
export function getItemDuration(item) {
  return itemDurationSec(item, state.durationCache);
}

async function fetchAccountsMap() {
  const tempMap = {};

  try {
    const data = await serverGet('/accounts');
    const accounts = data.MediaContainer?.Account || [];
    accounts.forEach((a) => {
      if (a.id !== undefined && a.name) {
        tempMap[String(a.id)] = a.name;
      }
    });
  } catch (_) {
    // No account list: names fall back to "Account <id>".
  }

  try {
    const userData = await plexTvRequest('/api/v2/user', { retries: 0 });
    const friendlyName = userData?.friendly_name || userData?.title || userData?.username;
    if (friendlyName) {
      tempMap['1'] = friendlyName;
    }
  } catch (_) {
    // plex.tv unreachable: the owner falls back to the server name below.
  }

  const ownerName = tempMap['1'];
  if (ownerName) {
    tempMap['0'] = ownerName;
    state.statsAdminUsername = ownerName;
  } else {
    state.statsAdminUsername = state.serverName || 'Owner';
    tempMap['1'] = state.statsAdminUsername;
    tempMap['0'] = state.statsAdminUsername;
  }

  state.accountsMap = tempMap;
}

export function ensureAccountsMapLoaded() {
  if (!state.accountsMapPromise) {
    state.accountsMapPromise = fetchAccountsMap();
  }
  return state.accountsMapPromise;
}

/** Display name for a history row's account (see accountNameFor). */
export function resolveAccountName(row) {
  return accountNameFor(row, state.accountsMap, state.statsAdminUsername);
}

/**
 * Ask plex.tv which accounts can use this server now (see currentAccounts.js).
 * Needs the owner's plex.tv token, so it only works on servers you own.
 * @returns {Promise<Set<string>|null>} null when unknown: list every account.
 */
async function fetchCurrentAccountIds() {
  try {
    const machineId = await getServerMachineId();
    if (!machineId) return null;

    const xml = await plexTvRequest('/api/users', {
      headers: { Accept: 'application/xml' },
      responseType: 'text',
      retries: 0,
    });
    return parseCurrentAccountIds(xml, machineId);
  } catch (err) {
    console.warn('Could not read the current accounts from plex.tv:', err);
    return null;
  }
}

/** Load the current account IDs once per sign-in into state.currentAccountIds. */
export function ensureCurrentAccountIdsLoaded() {
  if (!state.currentAccountIdsPromise) {
    state.currentAccountIdsPromise = fetchCurrentAccountIds().then((ids) => {
      state.currentAccountIds = ids;
    });
  }
  return state.currentAccountIdsPromise;
}

/**
 * The connected server's machineIdentifier: stable even when its address
 * changes, so caches are keyed by it. Asked once per sign-in.
 * @returns {Promise<string|null>}
 */
export function getServerMachineId() {
  if (!state.serverMachineIdPromise) {
    state.serverMachineIdPromise = serverGet('/identity')
      .then((data) => data.MediaContainer?.machineIdentifier || null)
      .catch(() => {
        state.serverMachineIdPromise = null; // try again next time
        return null;
      });
  }
  return state.serverMachineIdPromise;
}
