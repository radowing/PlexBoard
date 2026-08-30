import '../css/style.css';
import { state } from './state.js';
import { fetchLatestStats } from './ui/overview.js';
import { fetchLibraries, scanAllLibraries } from './ui/libraries.js';
import { autoConnect, showSetupModal, hideSetupModal, loginWithPlex, connectToChosenServer, disconnectServer } from './auth.js';
import { initDOMCache, switchTab, toggleTheme } from './ui/core.js';
import { handleHistoryUserFilter, changeHistoryPage, exportHistoryCSV, prefetchHistory } from './ui/history.js';
import { fetchStatsTab } from './ui/stats.js';
import { retryConnection } from './ui/overview.js';

export function startTimers() {
  stopTimers();
  if (state.connectionStatus !== 'connected') return;
  
  let progressMs = 0;
  let currentCycle = 0;
  const C = 50.265;
  
  if (state.DOM.refreshCircle && state.DOM.refreshCircleTrack) {
    state.DOM.refreshCircle.style.transition = 'none';
    state.DOM.refreshCircle.style.strokeDashoffset = C;
    state.DOM.refreshCircleTrack.setAttribute('stroke', 'var(--border)');
    state.DOM.refreshCircle.setAttribute('stroke', 'currentColor');
    void state.DOM.refreshCircle.getBoundingClientRect(); 
    state.DOM.refreshCircle.style.transition = 'stroke-dashoffset 0.1s linear';
  }

  state.counterTimer = setInterval(() => {
    progressMs += 100;
    
    if (state.pollingInterval > 0) {
      const percent = Math.min(progressMs / state.pollingInterval, 1);
      const startOffset = C - (currentCycle * C);
      const offset = startOffset - (C * percent);
      
      if (state.DOM.refreshCircle) {
        state.DOM.refreshCircle.style.strokeDashoffset = offset;
      }
      
      if (progressMs >= state.pollingInterval) {
        progressMs = 0;
        currentCycle++;
        fetchLatestStats();
      }
    }
  }, 100);
}

export function stopTimers() {
  if (state.counterTimer) {
    clearInterval(state.counterTimer);
    state.counterTimer = null;
  }
  if (state.statusPollTimer) {
    clearInterval(state.statusPollTimer);
    state.statusPollTimer = null;
  }
}

export function handlePollingIntervalChange(value) {
  state.pollingInterval = parseInt(value);
  if (state.connectionStatus === 'connected') {
    startTimers();
  }
}

export function togglePasswordVisibility(id, btn) {
  const input = document.getElementById(id);
  if (input.type === 'password') {
    input.type = 'text';
    btn.textContent = 'Hide';
  } else {
    input.type = 'password';
    btn.textContent = 'Show';
  }
}

function handleKeyboardShortcut(e) {
  const tag = document.activeElement ? document.activeElement.tagName : '';
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  if (e.ctrlKey || e.altKey || e.metaKey) return;

  const tabMap = { '1': 'overview', '2': 'sessions', '3': 'libraries', '4': 'history', '5': 'stats', '6': 'settings' };
  if (tabMap[e.key] && state.connectionStatus === 'connected') {
    e.preventDefault();
    switchTab(tabMap[e.key]);
    return;
  }
  if ((e.key === 'r' || e.key === 'R') && state.connectionStatus === 'connected') {
    e.preventDefault();
    fetchLatestStats();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  initDOMCache();

  const savedTheme = localStorage.getItem('plexboardTheme');
  if (savedTheme === 'light' || (!savedTheme && window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches)) {
    document.body.classList.add('light-theme');
    state.theme = 'light';
    import('./ui/core.js').then(m => m.updateThemeToggleIcon());
  }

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
    
    autoConnect(storedUrl, storedToken, true);

    // Pre-load history and stats in the background after a short delay so the
    // initial overview fetch gets priority. Both are fire-and-forget.
    setTimeout(() => {
      prefetchHistory();
      fetchStatsTab(false);
    }, 1500);
  } else {
    showSetupModal();
  }
});

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js')
      .then(reg => console.log('[PWA] Service Worker registered:', reg.scope))
      .catch(err => console.error('[PWA] Service Worker registration failed:', err));
  });
}

if (window.navigator.standalone) {
  document.documentElement.classList.add('pwa-standalone');
}

window.addEventListener('pageshow', function (e) {
  if (e.persisted) {
    console.log('[PWA] Page restored from bfcache — reloading to fix env() values');
    window.location.reload();
  }
});

window.loginWithPlex              = loginWithPlex;
window.connectToChosenServer      = connectToChosenServer;
window.switchTab                  = switchTab;
window.toggleTheme                = toggleTheme;
window.togglePasswordVisibility   = togglePasswordVisibility;
window.retryConnection            = retryConnection;
window.handleHistoryUserFilter    = handleHistoryUserFilter;
window.changeHistoryPage          = changeHistoryPage;
window.exportHistoryCSV           = exportHistoryCSV;
window.fetchStatsTab              = fetchStatsTab;
window.handlePollingIntervalChange = handlePollingIntervalChange;
window.disconnectServer           = disconnectServer;
window.scanAllLibraries           = scanAllLibraries;
