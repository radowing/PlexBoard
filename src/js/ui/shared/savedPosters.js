// ── SAVED POSTERS ─────────────────────────────────────────────────────────────
// Keeps a small copy of the poster of what people play, while the server still
// has it, and gives it back after the title was deleted.

import { getServerMachineId, showKeyOf } from '../../plex/api.js';
import { posterOf } from '../../data/historyFilters.js';
import { imageUrl, serverGet } from '../../plex/http.js';
import { readPoster, savePoster, storedPosterIds } from '../../data/posterStore.js';
import { state } from '../../state.js';
import { posterKeyOf } from '../../data/titles.js';
import { html, nothing, until } from './lit.js';
import { filmIcon } from './poster.js';

/** As History shows them, on a sharp screen. */
const SIZE = { width: 80, height: 120, minSize: 1 };
/** Per call: the rest comes with later visits. */
const MOST_AT_ONCE = 300;
const REQUESTS_AT_ONCE = 2;

/** Posters that are stored, or were tried in this visit. */
let seen = null;
/** @type {{ id: string, path: string }[]} */
const queue = [];
let running = 0;

/** @type {Map<string, string|Promise<string>>} Image URLs of stored posters, '' for none. */
const urls = new Map();

const idOf = async (key) => `${await getServerMachineId()}|${key}`;

/** Where the server keeps an item's poster, as far as is known. */
export const posterPathOf = (item) => {
  const { thumbCache } = state;
  return posterOf(item) || thumbCache[item.ratingKey] || thumbCache[showKeyOf(item)] || '';
};

/**
 * Store the posters of some plays or sessions that aren't stored yet, in the
 * background. Never fails: without a copy, the page is as it was.
 * @param {object[]} items - The most important first.
 */
export async function rememberPosters(items) {
  if (state.demo) return; // its posters are drawn, and nobody deletes them
  try {
    const paths = new Map();
    for (const item of items) {
      const key = posterKeyOf(item);
      const path = posterPathOf(item);
      if (key && path && !paths.has(key)) paths.set(key, path);
    }
    if (paths.size === 0 || !(await getServerMachineId())) return;
    seen ??= storedPosterIds().then((ids) => new Set(ids));
    const known = await seen;
    let added = 0;
    for (const [key, path] of paths) {
      const id = await idOf(key);
      if (known.has(id)) continue;
      if (++added > MOST_AT_ONCE) break;
      known.add(id);
      queue.push({ id, path });
    }
    while (running < REQUESTS_AT_ONCE && queue.length > 0) work();
  } catch (err) {
    console.warn('Posters cannot be kept in this browser:', err);
  }
}

async function work() {
  running++;
  while (queue.length > 0) {
    const { id, path } = queue.shift();
    try {
      const image = await serverGet(
        '/photo/:/transcode',
        { url: path, ...SIZE },
        { responseType: 'blob', retries: 0 },
      );
      if (!image.type.startsWith('image/')) continue;
      await savePoster(id, image);
    } catch {
      // Deleted already, or no room: the next visit tries again.
    }
  }
  running--;
}

/** Another server, or none: what waits belongs to the one before. */
export function forgetPosterQueue() {
  queue.length = 0;
}

/**
 * The stored poster of an item, as an image URL: right away when it is known,
 * else a promise. '' when there is none.
 * @param {object} item
 * @returns {string|Promise<string>}
 */
function savedPoster(item) {
  const key = posterKeyOf(item);
  if (!key || state.demo) return '';
  const cacheKey = `${state.plexUrl}|${key}`;
  if (!urls.has(cacheKey)) {
    const search = idOf(key)
      .then(readPoster)
      .then((image) => (image ? URL.createObjectURL(image) : ''))
      .catch(() => '');
    urls.set(cacheKey, search);
    search.then((url) => {
      // Not there now, but it may be stored later in this visit.
      if (url) urls.set(cacheKey, url);
      else urls.delete(cacheKey);
    });
  }
  return urls.get(cacheKey);
}

/** Posters the server turned out not to have. */
const brokenPosters = new Set();

/** Try them again. */
export const retryPosters = () => brokenPosters.clear();

/**
 * A play's poster from the server, else the copy kept from when it had it.
 * @param {object} row
 * @param {() => void} redraw - Called when the server turns out not to have it.
 */
export function posterImage(row, redraw) {
  const path = posterPathOf(row);
  if (path && !brokenPosters.has(path)) {
    const src = imageUrl('/photo/:/transcode', { url: path, ...SIZE });
    const onError = () => {
      brokenPosters.add(path);
      redraw();
    };
    if (src) return html`<img src=${src} alt="" loading="lazy" @error=${onError} />`;
  }
  const picture = (src) => (src ? html`<img src=${src} alt="" />` : filmIcon);
  const saved = savedPoster(row);
  return saved instanceof Promise ? until(saved.then(picture), nothing) : picture(saved);
}
