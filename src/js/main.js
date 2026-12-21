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
import { state } from './state.js';
import { fetchLatestStats } from './ui/overview.js';
import { fetchLibraries, scanAllLibraries } from './ui/libraries.js';
import { showSetupModal, hideSetupModal, loginWithPlex } from './auth.js';
import { autoConnect, connectToChosenServer, disconnectServer } from './connection.js';
import { initDOMCache, switchTab, toggleTheme } from './ui/core.js';
import {
  handleHistoryUserFilter,
  changeHistoryPage,
  exportHistoryCSV,
  prefetchHistory,
} from './ui/history.js';
import { fetchStatsTab } from './ui/stats.js';
import { retryConnection } from './ui/overview.js';
import { startTimers, stopTimers, handlePollingIntervalChange } from './timers.js';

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

  if (TAB_KEY_MAP[e.key] && state.connectionStatus === 'connected') {
    e.preventDefault();
    switchTab(TAB_KEY_MAP[e.key]);
    return;
  }

  if ((e.key === 'r' || e.key === 'R') && state.connectionStatus === 'connected') {
    e.preventDefault();
    fetchLatestStats();
  }
}

// ── Password visibility toggle ────────────────────────────────────────────────

/**
 * Toggle an input between password and text modes.
 * @param {string} inputId - The id of the <input> element.
 * @param {HTMLButtonElement} btn - The toggle button element.
 */
function togglePasswordVisibility(inputId, btn) {
  const input = document.getElementById(inputId);
  if (!input) return;
  const isHidden = input.type === 'password';
  input.type = isHidden ? 'text' : 'password';
  btn.textContent = isHidden ? 'Hide' : 'Show';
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
  const historyFilter = document.getElementById('historyUserFilter');
  const pollingSelect = document.getElementById('pollingIntervalSelect');
  const btnRefreshStats = document.getElementById('btnRefreshStats');

  if (btnPlexLogin) btnPlexLogin.addEventListener('click', loginWithPlex);
  if (btnConnect) btnConnect.addEventListener('click', connectToChosenServer);
  if (btnThemeToggle) btnThemeToggle.addEventListener('click', toggleTheme);
  if (btnSignOut) btnSignOut.addEventListener('click', disconnectServer);
  if (btnRetry) btnRetry.addEventListener('click', retryConnection);
  if (btnScanAll) btnScanAll.addEventListener('click', scanAllLibraries);
  if (btnExportCSV) btnExportCSV.addEventListener('click', exportHistoryCSV);
  if (btnRefreshStats) btnRefreshStats.addEventListener('click', () => fetchStatsTab(true));

  if (btnPrevHistory) btnPrevHistory.addEventListener('click', () => changeHistoryPage(-1));
  if (btnNextHistory) btnNextHistory.addEventListener('click', () => changeHistoryPage(1));

  if (historyFilter)
    historyFilter.addEventListener('change', (e) => handleHistoryUserFilter(e.target.value));
  if (pollingSelect)
    pollingSelect.addEventListener('change', (e) => handlePollingIntervalChange(e.target.value));

  // ── Navigation (sidebar items + any inline [data-tab] link buttons) ──
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // ── Password visibility toggles ──
  document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    btn.addEventListener('click', () => {
      togglePasswordVisibility(btn.dataset.togglePassword, btn);
    });
  });
}

// ── Bootstrap ─────────────────────────────────────────────────────────────────

window.addEventListener('DOMContentLoaded', () => {
  initDOMCache();
  wireEventListeners();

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
    import('./ui/core.js').then((m) => m.updateThemeToggleIcon());
  }

  // Pause polling when the tab is hidden; resume when visible again.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      stopTimers();
    } else {
      startTimers();
      if (state.connectionStatus === 'connected') {
        fetchLatestStats();
      }
    }
  });

  document.addEventListener('keydown', handleKeyboardShortcut);

  // Broken avatar images fall back to the text in their data-fallback
  // attribute. Image error events don't bubble, so listen in the capture phase.
  // This replaces inline onerror="" handlers, which mixed user data into JS.
  document.addEventListener(
    'error',
    (e) => {
      const img = e.target;
      if (!(img instanceof HTMLImageElement) || img.dataset.fallback === undefined) return;
      const parent = img.parentElement;
      if (parent) parent.textContent = img.dataset.fallback;
    },
    true,
  );

  // ── Restore stored session ──
  const storedUrl = localStorage.getItem('plexUrl');
  const storedToken = localStorage.getItem('plexToken');

  if (storedUrl && storedToken) {
    state.plexUrl = storedUrl;
    state.plexToken = storedToken;
    state.serverName = localStorage.getItem('plexServerName') || 'Connecting...';
    state.serverVersion = localStorage.getItem('plexServerVersion') || '0.0.0';
    state.connectionStatus = 'connected';

    document.getElementById('topBarServerName').textContent = state.serverName;
    document.getElementById('topBarServerVersion').textContent = `v${state.serverVersion}`;
    document.getElementById('statusDot').className = 'status-dot green';
    document.getElementById('globalCorsWarning').style.display = 'none';

    hideSetupModal();

    fetchLatestStats();
    fetchLibraries();

    // Validate stored credentials silently in the background.
    autoConnect(storedUrl, storedToken, true);

    // Pre-load history and stats so those tabs open instantly.
    // Delayed slightly so the initial overview fetch gets priority.
    setTimeout(() => {
      prefetchHistory();
      fetchStatsTab(false);
    }, 1500);
  } else {
    showSetupModal();
  }
});

// ── PWA registration ──────────────────────────────────────────────────────────

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js')
      .then((reg) => console.log('[PWA] Service Worker registered:', reg.scope))
      .catch((err) => console.error('[PWA] Service Worker registration failed:', err));
  });
}

// Mark the document root when running as an installed PWA (iOS Safari).
if (window.navigator.standalone) {
  document.documentElement.classList.add('pwa-standalone');
}

// Reload when restored from the browser's back-forward cache to avoid stale
// env() values (a known Safari iOS issue with safe-area-inset).
window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    console.log('[PWA] Page restored from bfcache - reloading to fix env() values.');
    window.location.reload();
  }
});
