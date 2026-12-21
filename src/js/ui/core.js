import { state } from '../state.js';
import { escapeHtml } from '../utils.js';
import { fetchLatestStats } from './overview.js';
import { fetchHistory } from './history.js';
import { fetchStatsTab } from './stats.js';
import { initBandwidthChart } from './overview.js';
import { rebuildStatsCharts } from './stats.js';

export function setFeedbackMessage(element, message, type = 'error') {
  if (!element) return;
  const iconSvg = type === 'success'
    ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>'
    : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>';
  element.className = `feedback-message ${type}`;
  element.innerHTML = `${iconSvg} <span>${escapeHtml(message)}</span>`;
  element.style.display = 'flex';
}

export function initDOMCache() {
  state.DOM.kpiActiveStreams    = document.getElementById('kpiActiveStreams');
  state.DOM.kpiTranscoding     = document.getElementById('kpiTranscoding');
  state.DOM.kpiLibraries       = document.getElementById('kpiLibraries');
  state.DOM.kpiServerVersion   = document.getElementById('kpiServerVersion');
  state.DOM.refreshCircle      = document.getElementById('refreshCircle');
  state.DOM.refreshCircleTrack = document.getElementById('refreshCircleTrack');
  state.DOM.statusDot          = document.getElementById('statusDot');
  state.DOM.globalCorsWarning  = document.getElementById('globalCorsWarning');
  state.DOM.sessionsGrid       = document.getElementById('sessionsGrid');
  state.DOM.sessionsCountBadge = document.getElementById('sessionsCountBadge');
  state.DOM.overviewMiniList   = document.getElementById('overviewMiniSessionsList');
  state.DOM.historyTableBody   = document.getElementById('historyTableBody');
  state.DOM.historyUserFilter  = document.getElementById('historyUserFilter');
  state.DOM.historyPagLabel    = document.getElementById('historyPaginationLabel');
  state.DOM.btnPrevHistory     = document.getElementById('btnPrevHistory');
  state.DOM.btnNextHistory     = document.getElementById('btnNextHistory');
  state.DOM.retryCountdown     = document.getElementById('retryCountdown');
  state.DOM.btnRetryConnection = document.getElementById('btnRetryConnection');
}

export function switchTab(tabId) {
  if (state.activeTab === tabId && tabId !== 'history') return; 
  state.activeTab = tabId;
  
  document.querySelectorAll('.sidebar-nav-item').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabId);
  });

  document.querySelectorAll('.tab-view').forEach(view => {
    view.classList.toggle('active', view.id === `view-${tabId}`);
  });

  if (tabId === 'overview') {
    if (!state.bandwidthChartInstance) {
      initBandwidthChart();
    }
  } else if (tabId === 'history') {
    fetchHistory();
  } else if (tabId === 'stats') {
    fetchStatsTab(false);
  }
}

export function toggleTheme() {
  if (state.theme === 'dark') {
    document.body.classList.add('light-theme');
    state.theme = 'light';
  } else {
    document.body.classList.remove('light-theme');
    state.theme = 'dark';
  }
  localStorage.setItem('plexboardTheme', state.theme);
  updateThemeToggleIcon();
  
  if (state.bandwidthChartInstance) {
    state.bandwidthChartInstance.destroy();
    state.bandwidthChartInstance = null;
    initBandwidthChart();
  }
  if (state.statsLoaded) {
    rebuildStatsCharts();
  }
}

export function updateThemeToggleIcon() {
  const btn = document.getElementById('themeToggleBtn');
  if (state.theme === 'light') {
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="5"></circle>
        <line x1="12" y1="1" x2="12" y2="3"></line>
        <line x1="12" y1="21" x2="12" y2="23"></line>
        <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line>
        <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
        <line x1="1" y1="12" x2="3" y2="12"></line>
        <line x1="21" y1="12" x2="23" y2="12"></line>
        <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line>
        <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
      </svg>
    `;
  } else {
    btn.innerHTML = `
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
      </svg>
    `;
  }
}

export function getAvatarColor(username) {
  if (!username) username = "Unknown";
  if (state.avatarColorCache.has(username)) return state.avatarColorCache.get(username);
  let hash = 0;
  for (let i = 0; i < username.length; i++) {
    hash = username.charCodeAt(i) + ((hash << 5) - hash);
  }
  const h = Math.abs(hash % 360);
  const color = `hsl(${h}, 62%, 45%)`;
  state.avatarColorCache.set(username, color);
  return color;
}

