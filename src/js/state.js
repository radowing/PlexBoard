// ── STATE MODULE ────────────────────────────────────────────────────────────
// Single source of truth for all runtime state shared across modules.
// Import `state` (mutable reference) into any module that needs to read or
// write app state. Never create local copies - always mutate the same object.

import { NO_FILTERS } from './data/historyFilters.js';

const MAX_CHART_POINTS = 60;
/**
 * Poll the sessions every 2 s. The refresh ring fills (or empties) once per
 * poll, and the bandwidth chart gets one point per poll, so the two move
 * together. Plex notifications refresh the sessions in between.
 */
export const DEFAULT_POLL_MS = 2000;
export const HISTORY_LIMIT = 20;

export const state = {
  plexUrl: '',
  plexToken: '',
  serverName: 'Offline',
  serverVersion: '0.0.0',
  connectionStatus: 'disconnected', // 'connected' or 'disconnected'

  // The demo (opened with ?demo): { fetch, imageUrl } that answer in place of
  // Plex (see demo.js). null for a real server.
  demo: null,

  // Plex OAuth & Discovery variables
  discoveredServers: [],
  currentPinId: null,
  plexPollInterval: null,
  authPopup: null,

  activeTab: 'overview',
  theme: 'dark',

  // Polling Intervals
  pollingInterval: DEFAULT_POLL_MS,
  counterTimer: null,
  bandwidthSamplePending: false, // the next /status/sessions answer is a chart point

  // Bandwidth History
  bandwidthData: {
    labels: Array(MAX_CHART_POINTS).fill(''),
    lan: Array(MAX_CHART_POINTS).fill(null),
    wan: Array(MAX_CHART_POINTS).fill(null),
  },
  bandwidthChartInstance: null,

  // Library breakdown details
  librariesCache: [],
  librariesLoaded: false,

  // Stats Tab state
  statsLoaded: false,
  statsUser: '', // account ID of the user page, '' for everyone's Stats
  statsRange: null, // a key of STATS_RANGES; null until the tab first loads
  statsAdminUsername: null,
  accountsMap: {},
  accountThumbs: {}, // account ID -> addresses of the profile picture, best first
  accountsMapPromise: null,
  currentAccountIds: null, // Set of account IDs that can use the server now; null = unknown
  currentAccountIdsPromise: null,
  serverMachineIdPromise: null,
  statsChartInstance: null,
  statsAggregated: null,

  // Duration Cache (localStorage)
  durationCache: {},
  // ratingKey -> the name its length is averaged under (lengthKeyOf), kept with it
  lengthKeys: {},

  // Thumbnail Cache - keyed by ratingKey (populated from full metadata fetches)
  thumbCache: {},

  // Year Cache - keyed by ratingKey (for movies/shows that omit year in history API)
  yearCache: {},

  // History state
  historyCached: [],
  historyPage: 1,
  historyTotalCount: 0,
  historyFilters: { ...NO_FILTERS },
  historyCacheLoaded: false, // true while historyCached holds page 1 without filters
  historyPlays: null, // { sinceSec, rows }: the plays the filters search, once loaded

  // Sessions state
  allSessions: [],
  playbackClocks: new Map(), // session key -> PlaybackClock (see playbackClock.js)
  sourceMedia: {}, // ratingKey -> the file's Media versions; null while unknown
  progressRafId: null,
  sessionsFetchInFlight: false, // true while a /status/sessions poll is pending

  // Error retry state
  retryCountdown: 0,
  retryTimer: null,

  // General caches
  DOM: {},
  avatarColorCache: new Map(),
  devicesMap: {},
};

// ── Persistence: Duration Cache ──────────────────────────────────────────────
// Persisted to localStorage so history and stats tabs don't re-fetch durations
// for items already seen in previous sessions.
const DURATION_CACHE_KEY = 'plexboard_durations';
const LENGTH_KEYS_KEY = 'plexboard_length_keys';
try {
  // The first cache held seconds a thousand times too long for items under 100 s.
  localStorage.removeItem('plexboard_duration_cache');
  state.durationCache = JSON.parse(localStorage.getItem(DURATION_CACHE_KEY)) || {};
  state.lengthKeys = JSON.parse(localStorage.getItem(LENGTH_KEYS_KEY)) || {};
} catch (_) {
  state.durationCache = {};
  state.lengthKeys = {};
}

export function saveDurationCache() {
  // Demo items must not end up in the real server's cache.
  if (state.demo) return;
  try {
    localStorage.setItem(DURATION_CACHE_KEY, JSON.stringify(state.durationCache));
    localStorage.setItem(LENGTH_KEYS_KEY, JSON.stringify(state.lengthKeys));
  } catch (err) {
    console.warn('Failed to save duration cache to localStorage:', err);
  }
}
