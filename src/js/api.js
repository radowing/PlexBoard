import { state, saveDurationCache } from './state.js';
import { normalizePlatform } from './utils.js';
import { getOrCreateClientIdentifier } from './clientId.js';
import { parseCurrentAccountIds } from './currentAccounts.js';

/** Returns the standard Plex request headers for the current session. */
export function getPlexHeaders() {
  return {
    Accept: 'application/json',
    'X-Plex-Token': state.plexToken,
    'X-Plex-Client-Identifier': getOrCreateClientIdentifier(),
    'X-Plex-Product': 'PlexBoard',
    'X-Plex-Version': '1.0.0',
  };
}

export async function fetchDevices() {
  if (state.connectionStatus !== 'connected') return;
  try {
    const res = await fetch(`${state.plexUrl}/devices?X-Plex-Token=${state.plexToken}`, {
      headers: getPlexHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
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
    }
  } catch (err) {
    console.error('Failed to fetch devices:', err);
  }
}

/**
 * Metadata requests that are still running, keyed by ratingKey. The History
 * prefetch and the Stats tab load at the same time and often need the same
 * items; sharing one request per item stops them fetching everything twice.
 * @type {Map<string, Promise<void>>}
 */
const metadataInFlight = new Map();

/**
 * Fetch full metadata for one item and fill the duration, thumbnail and year
 * caches. Fields the item doesn't have are cached as null, so they are not
 * requested again on every load.
 * @param {string} key - ratingKey
 */
async function fetchItemMetadata(key) {
  try {
    const res = await fetch(
      `${state.plexUrl}/library/metadata/${key}?X-Plex-Token=${state.plexToken}`,
      {
        headers: getPlexHeaders(),
      },
    );
    if (res.ok) {
      const data = await res.json();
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
    }
  } catch (e) {
    console.warn(`Failed to fetch duration for key ${key}:`, e);
  }
  // Fallback flag to prevent redundant API queries for unavailable/deleted items
  state.durationCache[key] = null;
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
    await Promise.all(
      batch.map((key) => {
        let pending = metadataInFlight.get(key);
        if (!pending) {
          pending = fetchItemMetadata(key).finally(() => metadataInFlight.delete(key));
          metadataInFlight.set(key, pending);
        }
        return pending;
      }),
    );
  }
  saveDurationCache();
}

export function getItemDuration(item) {
  if (!item) return 0;

  // 1. If the item already has a valid duration, use it
  if (item.duration && item.duration > 0) {
    return item.duration > 100000 ? Math.floor(item.duration / 1000) : Math.floor(item.duration);
  }

  // 2. Check the localStorage duration cache
  const key = item.ratingKey;
  if (key && state.durationCache[key] !== undefined && state.durationCache[key] !== null) {
    return state.durationCache[key];
  }

  // 3. Fallback estimated duration in seconds
  if (item.type === 'movie') return 6000;
  if (item.type === 'episode') return 2400;
  if (item.type === 'track') return 210;
  return 1800;
}

async function fetchAccountsMap() {
  const tempMap = {};

  try {
    const res = await fetch(`${state.plexUrl}/accounts?X-Plex-Token=${state.plexToken}`, {
      headers: getPlexHeaders(),
    });
    if (res.ok) {
      const data = await res.json();
      const accounts = data.MediaContainer?.Account || [];
      accounts.forEach((a) => {
        if (a.id !== undefined && a.name) {
          tempMap[String(a.id)] = a.name;
        }
      });
    }
  } catch (_) {
    // No account list: names fall back to "Account <id>".
  }

  try {
    const userRes = await fetch(`https://plex.tv/api/v2/user?X-Plex-Token=${state.plexToken}`, {
      headers: getPlexHeaders(),
    });
    if (userRes.ok) {
      const userData = await userRes.json();
      const friendlyName = userData?.friendly_name || userData?.title || userData?.username;
      if (friendlyName) {
        tempMap['1'] = friendlyName;
      }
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

export function resolveAccountName(row) {
  if (row.accountID !== undefined) {
    return state.accountsMap[String(row.accountID)] || `Account ${row.accountID}`;
  }
  return state.statsAdminUsername || 'Unknown';
}

/**
 * Ask plex.tv which accounts can use this server now (see currentAccounts.js).
 * Needs the owner's plex.tv token, so it only works on servers you own.
 * @returns {Promise<Set<string>|null>} null when unknown: list every account.
 */
async function fetchCurrentAccountIds() {
  try {
    const identityRes = await fetch(`${state.plexUrl}/identity`, { headers: getPlexHeaders() });
    if (!identityRes.ok) return null;
    const machineId = (await identityRes.json()).MediaContainer?.machineIdentifier;
    if (!machineId) return null;

    const res = await fetch('https://plex.tv/api/users', {
      headers: {
        ...getPlexHeaders(),
        Accept: 'application/xml',
        'X-Plex-Token': localStorage.getItem('plexUserToken') || state.plexToken,
      },
    });
    if (!res.ok) return null;
    return parseCurrentAccountIds(await res.text(), machineId);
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
