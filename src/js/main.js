// ── MAIN ENTRY POINT ──────────────────────────────────────────────────────────
// Application bootstrap: initialises the DOM cache, applies the saved theme,
// restores a previous session from localStorage, and wires all event listeners.
//
// Global `window.*` assignments are intentionally removed.
// All event handlers are attached with addEventListener so that the HTML stays
// free of inline onclick attributes and the coupling between markup and logic
// is minimal.

// Geist, self-hosted: per-script subsets, so a page only loads the ones it uses.
import '@fontsource-variable/geist';
import '../css/style.css';
import { state, DEFAULT_POLL_MS } from './state.js';
import { NO_FILTERS } from './data/historyFilters.js';
import { on } from './events.js';
import {
  PLAY_WRITTEN_MS,
  expectNewPlay,
  fetchLatestStats,
  initOverviewTips,
  resetOverview,
  retryConnection,
} from './ui/overview/overview.js';
import { initBandwidthChart, seedBandwidthHistory } from './ui/overview/bandwidth.js';
import { fetchLibraries, resetLibraries, scanAllLibraries } from './ui/overview/libraries.js';
import { loginWithPlex } from './plex/auth.js';
import { showSetupModal, hideSetupModal } from './ui/setupModal.js';
import {
  autoConnect,
  connectToChosenServer,
  disconnectServer,
  expireSession,
} from './plex/connection.js';
import { initDOMCache, setVisible, toggleTheme, updateThemeToggleIcon } from './ui/shared/core.js';
import {
  fetchHistory,
  changeHistoryPage,
  clearHistoryFilters,
  exportHistoryCSV,
  forgetHistory,
  prefetchHistory,
  refreshHistoryPictures,
  resetHistory,
  searchHistory,
  setHistoryFilters,
} from './ui/history.js';
import {
  fetchStatsTab,
  changeStatsRange,
  initStatsTips,
  reloadStats,
  renderRankings,
  resetStats,
} from './ui/stats/stats.js';
import { initSessionDetails } from './ui/sessions/sessionDetails.js';
import { initTooltip } from './ui/shared/tooltip.js';
import { renderStatsCharts, setActivityMeasure } from './ui/stats/charts.js';
import { startTimers, stopTimers } from './timers.js';
import { startLiveUpdates, stopLiveUpdates } from './plex/liveUpdates.js';
import { goTo, loadTab, openAddress, syncAddress } from './navigation.js';
import { forgetLifetime, renderUserPage } from './ui/stats/userPage.js';
import { initPwa } from './pwa.js';
import { isDemoRequested, loadDemo, exitDemo } from './demo/demo.js';

// ── App events (see events.js) ────────────────────────────────────────────────

on('poll', () => fetchLatestStats());

on('tab', (tabId) => {
  if (tabId === 'overview' && !state.bandwidthChartInstance) initBandwidthChart();
  else loadTab(tabId);
});

on('route', syncAddress);
on('connected', openAddress);
window.addEventListener('popstate', () => {
  if (state.connectionStatus === 'connected') openAddress();
});

on('theme', () => {
  // Charts read their colours when drawn, so draw them again.
  if (state.bandwidthChartInstance) initBandwidthChart();
  renderStatsCharts();
});

on('unauthorized', () => expireSession());

on('pictures', () => {
  // Sessions draw themselves with every poll.
  refreshHistoryPictures();
  renderRankings();
  renderUserPage();
});

on('signedOut', () => {
  resetOverview();
  resetLibraries();
  resetHistory();
  resetStats();
});

on('showHistory', (filters) => goTo({ tab: 'history', filters: { ...NO_FILTERS, ...filters } }));
on('showUser', (user) => goTo({ tab: 'stats', user }));

// The user's page says whether they are watching; their name may be known now.
on('sessions', () => {
  if (!state.statsUser) return;
  renderUserPage();
  syncAddress();
});

// A Plex notification: show the change now. The chart keeps to the poll
// timer, so this refresh adds no chart point.
on('refresh', () => fetchLatestStats({ sample: false }));
on('playbackStopped', () => {
  // A finished play is a new history row: load it next time those tabs open.
  forgetHistory();
  expectNewPlay();
  state.statsLoaded = false;
  if (state.activeTab === 'history') fetchHistory();
  // A user's page says when they last watched something: keep it true.
  setTimeout(() => {
    forgetLifetime();
    if (state.activeTab === 'stats' && state.statsUser) reloadStats();
  }, PLAY_WRITTEN_MS);
});

/** Refresh now and start the ring's cycle again, so the two stay in step. */
function refreshNow() {
  startTimers();
  fetchLatestStats();
}

// ── Keyboard shortcuts ────────────────────────────────────────────────────────

/** Number-key → tab mapping for keyboard navigation. */
const TAB_KEY_MAP = {
  1: 'overview',
  2: 'sessions',
  3: 'history',
  4: 'stats',
};

/**
 * Handle global keyboard shortcuts.
 * Ignores events when focus is inside a text input or modified by Ctrl/Alt/Meta.
 * @param {KeyboardEvent} e
 */
function handleKeyboardShortcut(e) {
  const tag = document.activeElement ? document.activeElement.tagName : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  if (document.querySelector('dialog[open]')) return;

  if (TAB_KEY_MAP[e.key] && state.connectionStatus === 'connected') {
    e.preventDefault();
    goTo({ tab: TAB_KEY_MAP[e.key] });
    return;
  }

  if ((e.key === 'r' || e.key === 'R') && state.connectionStatus === 'connected') {
    e.preventDefault();
    refreshNow();
  }
}

// ── Event wiring ──────────────────────────────────────────────────────────────

/**
 * Attach all event listeners to the DOM.
 * Called once after DOMContentLoaded to keep the HTML free of inline handlers.
 */
function wireEventListeners() {
  // ── Setup modal ──
  const btnPlexLogin = document.getElementById('btnPlexLogin');
  const btnConnect = document.getElementById('btnConnectServer');
  const btnThemeToggle = document.getElementById('themeToggleBtn');
  const btnSignOut = document.getElementById('btnSignOut');
  const btnRetry = document.getElementById('btnRetryConnection');
  const btnScanAll = document.getElementById('btn-scan-all');
  const btnExportCSV = document.getElementById('btnExportCSV');
  const btnPrevHistory = document.getElementById('btnPrevHistory');
  const btnNextHistory = document.getElementById('btnNextHistory');
  const btnRefreshStats = document.getElementById('btnRefreshStats');

  if (btnPlexLogin) btnPlexLogin.addEventListener('click', loginWithPlex);
  if (btnConnect) btnConnect.addEventListener('click', connectToChosenServer);
  if (btnThemeToggle) btnThemeToggle.addEventListener('click', toggleTheme);
  if (btnSignOut)
    btnSignOut.addEventListener('click', () => (state.demo ? exitDemo() : disconnectServer()));
  if (btnRetry) btnRetry.addEventListener('click', retryConnection);
  if (btnScanAll) btnScanAll.addEventListener('click', scanAllLibraries);
  if (btnExportCSV) btnExportCSV.addEventListener('click', exportHistoryCSV);
  if (btnRefreshStats) btnRefreshStats.addEventListener('click', () => fetchStatsTab(true));
  document.querySelectorAll('[data-stats-range]').forEach((btn) => {
    btn.addEventListener('click', () => changeStatsRange(btn.dataset.statsRange));
  });
  document.querySelectorAll('[data-stats-measure]').forEach((btn) => {
    btn.addEventListener('click', () => setActivityMeasure(btn.dataset.statsMeasure));
  });

  if (btnPrevHistory) btnPrevHistory.addEventListener('click', () => changeHistoryPage(-1));
  if (btnNextHistory) btnNextHistory.addEventListener('click', () => changeHistoryPage(1));

  for (const [id, filter] of [
    ['historyUserFilter', 'user'],
    ['historyTypeFilter', 'type'],
    ['historyRangeFilter', 'range'],
  ]) {
    document
      .getElementById(id)
      .addEventListener('change', (e) => setHistoryFilters({ [filter]: e.target.value }));
  }
  document
    .getElementById('historySearch')
    .addEventListener('input', (e) => searchHistory(e.target.value));
  document.getElementById('btnClearHistoryFilters').addEventListener('click', clearHistoryFilters);

  // ── Navigation (sidebar items + any inline [data-tab] link buttons) ──
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => goTo({ tab: btn.dataset.tab }));
  });
}

// ── Bootstrap ─────────────────────────────────────────────────────────────────

window.addEventListener('DOMContentLoaded', () => {
  initDOMCache();
  wireEventListeners();
  initTooltip();
  initSessionDetails();
  initStatsTips();
  initOverviewTips();

  // Show this page's exact origin in the connection help text.
  document.querySelectorAll('[data-page-origin]').forEach((el) => {
    el.textContent = window.location.origin;
  });

  // Restore theme from localStorage or honour the OS preference.
  const savedTheme = localStorage.getItem('plexboardTheme');
  if (
    savedTheme === 'light' ||
    (!savedTheme && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches)
  ) {
    document.body.classList.add('light-theme');
    state.theme = 'light';
    updateThemeToggleIcon();
  }

  // Pause polling when the tab is hidden; resume when visible again.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopTimers();
      stopLiveUpdates();
    } else {
      startLiveUpdates();
      if (state.connectionStatus === 'connected') refreshNow();
    }
  });

  document.addEventListener('keydown', handleKeyboardShortcut);

  // ── Demo, or restore stored session ──
  const storedUrl = localStorage.getItem('plexUrl');
  const storedToken = localStorage.getItem('plexToken');

  if (isDemoRequested()) {
    startDemo();
  } else if (storedUrl && storedToken) {
    enterApp(
      storedUrl,
      storedToken,
      localStorage.getItem('plexServerName') || 'Connecting...',
      localStorage.getItem('plexServerVersion') || '0.0.0',
    );
    // Validate stored credentials silently in the background.
    autoConnect(storedUrl, storedToken, true);
  } else {
    showSetupModal();
  }
});

/**
 * Show the app for a server straight away and start loading its data.
 * @param {string} url
 * @param {string} token
 * @param {string} serverName
 * @param {string} serverVersion
 */
function enterApp(url, token, serverName, serverVersion) {
  state.plexUrl = url;
  state.plexToken = token;
  state.serverName = serverName;
  state.serverVersion = serverVersion;
  state.connectionStatus = 'connected';

  document.getElementById('topBarServerName').textContent = state.serverName;
  document.getElementById('topBarServerVersion').textContent = `v${state.serverVersion}`;
  document.getElementById('statusDot').className = 'status-dot green';
  setVisible(document.getElementById('globalCorsWarning'), false);

  hideSetupModal();

  fetchLatestStats();
  fetchLibraries();
  openAddress();

  // Pre-load history and stats so those tabs open instantly.
  // Delayed slightly so the initial overview fetch gets priority.
  setTimeout(() => {
    prefetchHistory();
    fetchStatsTab(false);
  }, 1500);
}

/** Run the app on made-up data (see demo.js). */
async function startDemo() {
  let demo;
  try {
    demo = await loadDemo();
  } catch (err) {
    console.error('Could not load the demo:', err);
    showSetupModal();
    return;
  }
  state.demo = demo;

  setVisible(document.getElementById('demoBadge'), true);
  const btnSignOut = document.getElementById('btnSignOut');
  btnSignOut.title = 'Exit demo';
  btnSignOut.setAttribute('aria-label', 'Exit demo');

  // Start the bandwidth chart with the last couple of minutes, one sample per poll.
  const now = Date.now();
  const points = state.bandwidthData.labels.length - 1;
  seedBandwidthHistory(
    Array.from({ length: points }, (_, i) =>
      demo.bandwidthAt(now - (points - i) * DEFAULT_POLL_MS),
    ),
  );

  const { friendlyName, version } = (await (await demo.fetch(`${demo.url}/`)).json())
    .MediaContainer;
  enterApp(demo.url, 'demo', friendlyName, version);
}

// ── PWA ───────────────────────────────────────────────────────────────────────

initPwa();

// Mark the document root when running as an installed PWA (iOS Safari).
if (window.navigator.standalone) {
  document.documentElement.classList.add('pwa-standalone');
}
