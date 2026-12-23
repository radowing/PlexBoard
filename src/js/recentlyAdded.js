// ── RECENTLY ADDED ────────────────────────────────────────────────────────────
// Turns what Plex lists as recently added into the posters the Overview shows.
// Pure: no DOM, no network, no shared state.
//
// /library/recentlyAdded holds movies, seasons and albums, each with its own
// fields: a season names its show in `parentTitle`, an album its artist. Some
// servers list single episodes or whole shows too.

import { episodeCode, posterOf } from './historyFilters.js';

/** The kind of play each type leads to (see PLAY_TYPES), for its colour and name. */
const KINDS = {
  movie: 'movie',
  show: 'episode',
  season: 'episode',
  episode: 'episode',
  artist: 'track',
  album: 'track',
  track: 'track',
};

/** What a show's additions have in common; everything else stands alone. */
function groupKeyOf(item) {
  if (item.type === 'season') return item.parentRatingKey || item.parentTitle || item.ratingKey;
  if (item.type === 'episode') {
    return item.grandparentRatingKey || item.grandparentTitle || item.ratingKey;
  }
  return item.ratingKey;
}

/** The two lines that name a single addition. */
function titlesOf(item) {
  switch (item.type) {
    case 'season':
      return { title: item.parentTitle || 'TV Show', subtitle: item.title || 'New season' };
    case 'episode':
      return {
        title: item.grandparentTitle || 'TV Show',
        subtitle: [episodeCode(item), item.title].filter(Boolean).join(' - '),
      };
    case 'album':
      return { title: item.title || 'Album', subtitle: item.parentTitle || 'Album' };
    default:
      return { title: item.title || 'Untitled', subtitle: String(item.year || '') };
  }
}

/** The same for several seasons or episodes of one show. */
function groupTitlesOf(items) {
  const seasons = items.filter((item) => item.type === 'season').length;
  const episodes = items.filter((item) => item.type === 'episode').length;
  const subtitle = seasons > 1 ? `${seasons} seasons` : seasons ? 'New episodes' : '';
  return { ...titlesOf(items[0]), subtitle: subtitle || `${episodes} episodes` };
}

/** The show's own poster stands for several of its seasons. */
const showPosterOf = (item) => item.grandparentThumb || item.parentThumb || item.thumb;

/** A single addition's poster: a season has its own, or else borrows the show's. */
const ownPosterOf = (item) =>
  item.type === 'season' ? item.thumb || item.parentThumb : posterOf(item) || item.parentThumb;

/**
 * @typedef {object} Addition
 * @property {string} key
 * @property {'movie'|'episode'|'track'|'other'} kind
 * @property {string} title
 * @property {string} subtitle
 * @property {string} [poster]  - Its path on the server.
 * @property {boolean} isSquare - An album cover, not a poster.
 * @property {number} addedAt   - Epoch seconds.
 * @property {string} library
 */

/**
 * What was added, newest first, with one entry per show: a show added whole
 * would otherwise fill the row with its seasons.
 * @param {object[]} items - Metadata of /library/recentlyAdded.
 * @returns {Addition[]}
 */
export function groupAdditions(items) {
  const groups = new Map();
  for (const item of [...items].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0))) {
    const key = String(groupKeyOf(item));
    if (groups.has(key)) groups.get(key).push(item);
    else groups.set(key, [item]);
  }
  return [...groups].map(([key, group]) => {
    const [newest] = group;
    const isGroup = group.length > 1;
    const kind = KINDS[newest.type] || 'other';
    return {
      key,
      kind,
      ...(isGroup ? groupTitlesOf(group) : titlesOf(newest)),
      poster: isGroup ? showPosterOf(newest) : ownPosterOf(newest),
      isSquare: kind === 'track',
      addedAt: newest.addedAt || 0,
      library: newest.librarySectionTitle || '',
    };
  });
}
