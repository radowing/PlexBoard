import { state, saveDurationCache } from '../state.js';
import { normalizePlatform } from '../utils.js';
import { parseCurrentAccountIds, parsePictures } from './currentAccounts.js';
import { emit } from '../events.js';
import { itemDurationSec, knownDurationSec, accountNameFor } from '../data/statsAggregate.js';
import { lengthKeyOf, typicalLengths } from '../data/titles.js';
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
      cacheMetadata(key, metadata);
      return;
    }
  } catch (err) {
    if (!(err instanceof PlexHttpError && err.status === 404)) {
      console.warn(`Failed to fetch metadata for ${key}:`, err);
      return;
    }
  }
  cacheAsDeleted(key);
}

/** Fill the caches from an item's full metadata; fields it lacks become null. */
function cacheMetadata(key, metadata) {
  // The history endpoint can omit these. The show's poster or the album's cover
  // rather than a still from the episode.
  const { type, thumb: own, parentThumb: parent, grandparentThumb: grandparent } = metadata;
  let thumb = own || parent || grandparent;
  if (type === 'episode') thumb = grandparent || parent || own;
  if (type === 'track') thumb = parent || own || grandparent;
  state.thumbCache[key] = thumb || null;
  state.yearCache[key] = metadata.year || null;
  const durMs = parseInt(metadata.duration) || 0;
  if (durMs > 0) state.durationCache[key] = Math.floor(durMs / 1000);
  else state.durationCache[key] ??= null;
  typical = null;
}

/**
 * Remember that an item no longer exists, so it isn't requested again. What was
 * known about it stays: its real length is better than any estimate.
 */
function cacheAsDeleted(key) {
  state.durationCache[key] ??= null;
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

/** @type {import('../data/titles.js').TypicalLengths|null} Worked out when needed. */
let typical = null;

/** The average lengths of the titles whose length is known. */
export const getTypicalLengths = () =>
  (typical ??= typicalLengths(state.durationCache, state.lengthKeys));

/** Remember under which name each title's length counts. True when any is new. */
function rememberLengthKeys(items) {
  let changed = false;
  for (const item of items) {
    const key = lengthKeyOf(item);
    if (!key || !item.ratingKey || state.lengthKeys[item.ratingKey] === key) continue;
    state.lengthKeys[item.ratingKey] = key;
    changed = true;
  }
  if (changed) typical = null;
  return changed;
}

/**
 * Remember how long the titles being played are: they may be deleted before
 * anything else asks. Called with every poll, so it only stores what is new.
 * @param {object[]} sessions
 */
export function rememberSessionLengths(sessions) {
  let changed = rememberLengthKeys(sessions);
  for (const { ratingKey, duration } of sessions) {
    const sec = Math.floor(Number(duration) / 1000);
    if (!ratingKey || !(sec > 0) || state.durationCache[ratingKey] === sec) continue;
    state.durationCache[ratingKey] = sec;
    typical = null;
    changed = true;
  }
  if (changed) saveDurationCache();
}

/** The rating key of an episode's show, if the row has it. */
export const showKeyOf = ({ type, grandparentRatingKey, grandparentKey }) =>
  type === 'episode' ? String(grandparentRatingKey || grandparentKey?.split('/').pop() || '') : '';

const DURATIONS_PER_REQUEST = 50;
const DURATION_REQUESTS_AT_ONCE = 4;

/**
 * Find out how long many plays' titles are, for the Stats tab. Of the deleted
 * ones, a show without any known episode is asked for its usual length.
 * @param {object[]} rows - Plex history rows.
 * @param {() => boolean} [isCancelled] - Checked between requests.
 */
export async function fetchDurations(rows, isCancelled = () => false) {
  if (rememberLengthKeys(rows)) saveDurationCache();
  await fetchItemDurations(
    rows.map((row) => row.ratingKey),
    isCancelled,
  );

  const { byName } = getTypicalLengths();
  const shows = rows.filter(
    (row) =>
      showKeyOf(row) &&
      knownDurationSec(row, state.durationCache) === null &&
      !byName.has(lengthKeyOf(row)),
  );
  if (shows.length === 0) return;
  // Under the name the rows have, which may not be the show's any more.
  for (const row of shows) state.lengthKeys[showKeyOf(row)] = lengthKeyOf(row);
  await fetchItemDurations(shows.map(showKeyOf), isCancelled);
}

/**
 * Fill the duration cache for many items. A long range can hold thousands of
 * titles, so they are asked for in groups: Plex answers /library/metadata/1,2,3
 * with the ones that exist.
 */
async function fetchItemDurations(ratingKeys, isCancelled) {
  const missing = [...new Set(ratingKeys)].filter(
    (key) => key && state.durationCache[key] === undefined,
  );
  if (missing.length === 0) return;

  const groups = [];
  for (let i = 0; i < missing.length; i += DURATIONS_PER_REQUEST) {
    groups.push(missing.slice(i, i + DURATIONS_PER_REQUEST));
  }
  const worker = async () => {
    while (groups.length > 0 && !isCancelled()) await fetchDurationGroup(groups.shift());
  };
  await Promise.all(Array.from({ length: DURATION_REQUESTS_AT_ONCE }, worker));
  saveDurationCache();
}

/** @param {string[]} keys */
async function fetchDurationGroup(keys) {
  let items = [];
  try {
    const path = `/library/metadata/${keys.map(encodeURIComponent).join(',')}`;
    const data = await serverGet(path, null, { retries: 1 });
    items = data.MediaContainer?.Metadata || [];
  } catch (err) {
    // A 4xx is about the items asked for: go on to ask one by one.
    if (!(err instanceof PlexHttpError && err.status < 500)) {
      console.warn(`Failed to fetch metadata for ${keys.length} items:`, err);
      return;
    }
  }
  const wanted = new Set(keys);
  for (const item of items) {
    if (wanted.delete(String(item.ratingKey))) cacheMetadata(String(item.ratingKey), item);
  }
  // Several answers prove the server read the whole list, so the rest are
  // deleted. Fewer don't: ask for those one by one before writing them off.
  if (items.length > 1) wanted.forEach((key) => cacheAsDeleted(key));
  else for (const key of wanted) await fetchItemMetadata(key);
}

/**
 * Look up the file behind a session, once per item: a transcoding session only
 * describes what is sent. Fills state.sourceMedia.
 * @param {string} ratingKey
 */
export async function fetchSourceMedia(ratingKey) {
  if (!ratingKey || ratingKey in state.sourceMedia) return;
  state.sourceMedia[ratingKey] = null; // asked; stays so if there is no answer
  try {
    const data = await serverGet(`/library/metadata/${encodeURIComponent(ratingKey)}`, null, {
      retries: 1,
    });
    state.sourceMedia[ratingKey] = data.MediaContainer?.Metadata?.[0]?.Media || null;
  } catch (err) {
    console.warn(`Could not look up the file of ${ratingKey}:`, err);
  }
}

/** Seconds watched for a history row (see itemDurationSec). */
export function getItemDuration(item) {
  return itemDurationSec(item, state.durationCache, getTypicalLengths());
}

async function fetchAccountsMap() {
  const tempMap = {};
  const thumbs = {};

  try {
    const data = await serverGet('/accounts');
    const accounts = data.MediaContainer?.Account || [];
    accounts.forEach((a) => {
      if (a.id !== undefined && a.name) {
        tempMap[String(a.id)] = a.name;
      }
      if (a.thumb) thumbs[String(a.id)] = [a.thumb];
    });
  } catch (_) {
    // No account list: names fall back to "Account <id>".
  }

  try {
    const userData = await plexTvRequest('/api/v2/user', { retries: 0 });
    const friendlyName = userData?.friendly_name || userData?.title || userData?.username;
    if (friendlyName) {
      tempMap['1'] = friendlyName;
      if (userData.thumb) thumbs['1'] = [...(thumbs['1'] || []), userData.thumb];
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

  thumbs['0'] = thumbs['1'] ||= [];

  state.accountsMap = tempMap;
  state.accountThumbs = thumbs;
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

const plexTvXml = (path) =>
  plexTvRequest(path, {
    headers: { Accept: 'application/xml' },
    responseType: 'text',
    retries: 0,
  });

/** Add profile pictures from plex.tv to the ones the server knows. */
async function addPictures(users) {
  await ensureAccountsMapLoaded();
  const idOfName = new Map(
    Object.entries(state.accountsMap).map(([id, name]) => [name.toLowerCase(), id]),
  );
  let added = false;
  for (const { id, name, thumb } of users) {
    const account = id in state.accountsMap ? id : idOfName.get(name.toLowerCase());
    if (account === undefined) continue;
    const known = (state.accountThumbs[account] ||= []);
    if (known.includes(thumb)) continue;
    known.push(thumb);
    added = true;
  }
  if (added) emit('pictures');
}

/**
 * The server and plex.tv's list of friends can both lack the pictures of the
 * profiles in a Plex Home. The Home's own list has them.
 */
async function fetchHomePictures() {
  try {
    await ensureAccountsMapLoaded();
    const isMissing = (id) => id !== '0' && !state.accountThumbs[id]?.length;
    if (!Object.keys(state.accountsMap).some(isMissing)) return;
    await addPictures(parsePictures(await plexTvXml('/api/home/users')));
  } catch (err) {
    console.warn('Could not read the Plex Home profiles:', err);
  }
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

    const xml = await plexTvXml('/api/users');
    addPictures(parsePictures(xml));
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
      fetchHomePictures(); // nothing waits for these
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
