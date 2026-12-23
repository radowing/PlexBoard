// ── NAVIGATION ────────────────────────────────────────────────────────────────
// Opens tabs, filtered histories and user pages, and keeps the address bar in
// step (see routes.js). Going somewhere adds a step for the Back button; a
// filter or a time range only changes the address of where you are.

import { state } from './state.js';
import { formatRoute, parseRoute } from './routes.js';
import { switchTab } from './ui/shared/core.js';
import { fetchHistory, openHistoryFilters } from './ui/history.js';
import { closeSessionDetails } from './ui/sessions/sessionDetails.js';
import { fetchStatsTab, openStats } from './ui/stats/stats.js';
import { hideTooltip } from './ui/shared/tooltip.js';

const TITLES = { overview: '', sessions: 'Sessions', history: 'History', stats: 'Stats' };

/** True while something opens: what changes on the way is one step. */
let isOpening = false;

const addressOf = (hash) => window.location.pathname + window.location.search + hash;

const currentHash = () =>
  formatRoute({
    tab: state.activeTab,
    user: state.statsUser,
    range: state.statsRange,
    filters: state.historyFilters,
  });

/** Make the address say what is on screen, without a new step. */
export function syncAddress() {
  if (isOpening) return;
  if (currentHash() !== window.location.hash) {
    window.history.replaceState(null, '', addressOf(currentHash()));
  }
  updateTitle();
}

function updateTitle() {
  const { activeTab: tab, statsUser: user } = state;
  const place = tab === 'stats' && user ? state.accountsMap[user] || 'User' : TITLES[tab];
  document.title = place ? `${place} - PlexBoard` : 'PlexBoard - Plex Media Server Dashboard';
}

/** Load what a tab shows, unless it is there. */
export function loadTab(tab) {
  if (tab === 'history') fetchHistory();
  else if (tab === 'stats') fetchStatsTab(false);
}

/** @param {import('./routes.js').Route} route */
function show({ tab, user, range, filters }) {
  isOpening = true;
  try {
    hideTooltip();
    closeSessionDetails();
    if (tab === 'history' && filters) openHistoryFilters(filters);
    if (tab === 'stats') openStats({ user, range });
    // Switching loads the tab too, through the 'tab' event.
    if (!switchTab(tab)) loadTab(tab);
  } finally {
    isOpening = false;
  }
}

/**
 * Go somewhere. A tab without more than its name opens as it was left, except
 * that Stats are everyone's again.
 * @param {import('./routes.js').Route} route
 */
export function goTo(route) {
  show(route);
  if (route.user || route.filters) document.querySelector('.main-content').scrollTo({ top: 0 });
  if (currentHash() !== window.location.hash) {
    window.history.pushState(null, '', addressOf(currentHash()));
  }
  updateTitle();
}

/** Open what the address says: at the start, after signing in, on Back. */
export function openAddress() {
  show(parseRoute(window.location.hash));
  syncAddress();
}
