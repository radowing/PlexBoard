// ── HISTORY FILTERS ───────────────────────────────────────────────────────────
// What the History tab can be narrowed down to, and how plays are named and
// grouped there. Pure: no DOM, no network, no shared state.

import { localDateKey } from '../utils.js';
import { rangeStartSec } from './statsRanges.js';

/**
 * @typedef {object} HistoryFilters
 * @property {string} user   - Plex account ID, '' for everyone.
 * @property {string} type   - 'episode', 'movie' or 'track', '' for all.
 * @property {string} range  - A key of STATS_RANGES; 'all' for no limit.
 * @property {string} search - Words to find in the titles.
 */

/** @type {Readonly<HistoryFilters>} */
export const NO_FILTERS = Object.freeze({ user: '', type: '', range: 'all', search: '' });

/** @param {HistoryFilters} filters */
export const isFiltered = (filters) =>
  Object.keys(NO_FILTERS).some((key) => filters[key].trim() !== NO_FILTERS[key]);

/**
 * Whether the filters need the plays in the browser. Plex can narrow history
 * down to a user by itself, but it can't search it.
 * @param {HistoryFilters} filters
 */
export const needsLocalPlays = (filters) => isFiltered({ ...filters, user: '' });

/** Text to compare by: no case, no accents, one form of the Greek sigma. */
export const foldText = (text) =>
  text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replaceAll('ς', 'σ');

/** @type {WeakMap<object, string>} The searchable text of a play, made once. */
const searchTexts = new WeakMap();

function searchTextOf(row) {
  let text = searchTexts.get(row);
  if (text === undefined) {
    const parts = [row.grandparentTitle, row.parentTitle, row.title];
    text = foldText(parts.filter(Boolean).join(' '));
    searchTexts.set(row, text);
  }
  return text;
}

/**
 * The plays that match, in the order given. Every word of the search has to be
 * in the title, the show or artist, or the season or album.
 * @param {object[]} rows - Plex history rows.
 * @param {HistoryFilters} filters
 * @param {Date} [now]
 */
export function filterPlays(rows, { user, type, range, search }, now = new Date()) {
  const words = foldText(search).split(/\s+/).filter(Boolean);
  const since = rangeStartSec(range, now);
  // The owner's plays are stored as account 1, or as account 0 on some servers.
  const accounts = user === '1' ? ['0', '1'] : [user];
  return rows.filter(
    (row) =>
      (!user || accounts.includes(String(row.accountID))) &&
      (!type || row.type === type) &&
      (since === 0 || row.viewedAt >= since) &&
      words.every((word) => searchTextOf(row).includes(word)),
  );
}

/** 'S02E05', or as much of it as is known. */
export function episodeCode({ parentIndex, index }) {
  const part = (letter, n) => (n === undefined ? '' : `${letter}${String(n).padStart(2, '0')}`);
  return part('S', parentIndex) + part('E', index);
}

/**
 * The two lines that name a play.
 * @param {object} row
 * @param {number|null} [year] - For movies, whose history rows may lack it.
 * @returns {{ title: string, subtitle: string }}
 */
export function playTitles(row, year = row.year) {
  const join = (separator, ...parts) => parts.filter(Boolean).join(separator);
  if (row.type === 'episode') {
    return {
      title: row.grandparentTitle || 'TV Show',
      subtitle: join(' - ', episodeCode(row), row.title),
    };
  }
  if (row.type === 'track') {
    return {
      title: row.title || 'Track',
      subtitle: join(' - ', row.grandparentTitle, row.parentTitle),
    };
  }
  const kind = row.type === 'movie' || !row.type ? 'Movie' : 'Video';
  return { title: row.title || kind, subtitle: join(' · ', kind, year) };
}

/** The upright poster (or album cover) a play or session names, if any. */
export function posterOf(row) {
  if (row.type === 'episode') return row.grandparentThumb || row.parentThumb || row.thumb;
  if (row.type === 'track') return row.parentThumb || row.thumb || row.grandparentThumb;
  return row.thumb;
}

/**
 * Split plays into the local days they were watched on, keeping their order.
 * @param {object[]} rows
 * @param {Date} [now]
 * @returns {{ key: string, label: string, rows: object[] }[]}
 */
export function groupByDay(rows, now = new Date()) {
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const names = { [localDateKey(now)]: 'Today', [localDateKey(yesterday)]: 'Yesterday' };

  const days = [];
  for (const row of rows) {
    const date = row.viewedAt ? new Date(row.viewedAt * 1000) : null;
    const key = date ? localDateKey(date) : '';
    if (days.at(-1)?.key !== key) {
      days.push({
        key,
        label: date ? names[key] || dayLabel(date, now) : 'Unknown date',
        rows: [],
      });
    }
    days.at(-1).rows.push(row);
  }
  return days;
}

/** 'Monday, December 21', with the year when it is not this one. */
function dayLabel(date, now) {
  return date.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() && { year: 'numeric' }),
  });
}
