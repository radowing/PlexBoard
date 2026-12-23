// ── ROUTES ────────────────────────────────────────────────────────────────────
// The address of everything that can be opened, as the part after the '#', so
// that the site needs no rules on its host and a reload stays where it was:
//
//   (none)                              Overview
//   #sessions
//   #history?user=2&type=movie&range=week&search=dune
//   #stats?range=year
//   #user/2?range=year                  the stats of one user
//
// Pure: no DOM, no network, no shared state.

import { NO_FILTERS } from './data/historyFilters.js';
import { isStatsRange } from './data/statsRanges.js';

export const TABS = ['overview', 'sessions', 'history', 'stats'];

const isUser = (id) => /^\d+$/.test(id);

/** What each History filter accepts; anything else in an address is ignored. */
const FILTER_CHECKS = {
  user: isUser,
  type: (type) => ['episode', 'movie', 'track'].includes(type),
  range: isStatsRange,
  search: (text) => text.length <= 200,
};

/**
 * @typedef {object} Route
 * @property {string} tab
 * @property {string} [user]  - On 'stats': whose, '' for everyone's.
 * @property {string} [range] - On 'stats': a key of STATS_RANGES.
 * @property {import('./data/historyFilters.js').HistoryFilters} [filters] - On 'history'.
 */

/**
 * @param {string} hash - location.hash
 * @returns {Route} The Overview for an address that means nothing.
 */
export function parseRoute(hash) {
  const [path, query] = hash.replace(/^#\/?/, '').split('?', 2);
  const params = new URLSearchParams(query);
  const [place, id = ''] = path.split('/');
  const range = isStatsRange(params.get('range')) ? params.get('range') : undefined;

  if (place === 'user' && isUser(id)) return { tab: 'stats', user: id, range };
  if (place === 'stats') return { tab: 'stats', user: '', range };
  if (place === 'history') {
    const filters = { ...NO_FILTERS };
    for (const [name, isValid] of Object.entries(FILTER_CHECKS)) {
      const value = params.get(name);
      if (value && isValid(value)) filters[name] = value;
    }
    return { tab: 'history', filters };
  }
  return { tab: TABS.includes(place) ? place : 'overview' };
}

/**
 * @param {Route} route
 * @returns {string} '' for the Overview, else '#...'
 */
export function formatRoute({ tab, user, range, filters }) {
  if (tab === 'overview') return '';
  const params = new URLSearchParams();
  if (tab === 'stats' && range) params.set('range', range);
  if (tab === 'history') {
    for (const [name, value] of Object.entries(filters)) {
      if (value.trim() !== NO_FILTERS[name]) params.set(name, value.trim());
    }
  }
  const place = tab === 'stats' && user ? `user/${user}` : tab;
  return `#${[place, params.toString()].filter(Boolean).join('?')}`;
}
