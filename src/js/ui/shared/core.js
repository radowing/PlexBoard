import { state } from '../../state.js';
import { html, renderInto, trusted } from './lit.js';
import { emit } from '../../events.js';

/**
 * Show or hide an element with the `hidden` class. Use this, not
 * style.display: `.hidden` is `display: none !important`, which wins over any
 * inline display value, so setting style.display never showed these elements.
 * @param {HTMLElement|null} element
 * @param {boolean} visible
 */
export function setVisible(element, visible) {
  if (element) element.classList.toggle('hidden', !visible);
}

export function setFeedbackMessage(element, message, type = 'error') {
  if (!element) return;
  const icon =
    type === 'success'
      ? '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>'
      : '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>';
  element.className = `feedback-message ${type}`;
  renderInto(html`${trusted(icon)} <span>${message}</span>`, element);
}

export function initDOMCache() {
  state.DOM.kpiActiveStreams = document.getElementById('kpiActiveStreams');
  state.DOM.kpiTranscoding = document.getElementById('kpiTranscoding');
  state.DOM.refreshCircle = document.getElementById('refreshCircle');
  state.DOM.refreshCircleTrack = document.getElementById('refreshCircleTrack');
  state.DOM.statusDot = document.getElementById('statusDot');
  state.DOM.globalCorsWarning = document.getElementById('globalCorsWarning');
  state.DOM.sessionsGrid = document.getElementById('sessionsGrid');
  state.DOM.sessionsSummary = document.getElementById('sessionsSummary');
  state.DOM.overviewStreams = document.getElementById('overviewStreams');
  state.DOM.retryCountdown = document.getElementById('retryCountdown');
  state.DOM.btnRetryConnection = document.getElementById('btnRetryConnection');
}

/** How far down each tab was left. They share one scrolling element. */
const scrollPositions = new Map();

export const forgetScrollPositions = () => scrollPositions.clear();

/** @returns {boolean} False when the tab was open already. */
export function switchTab(tabId) {
  if (state.activeTab === tabId) return false;
  const scroller = document.querySelector('.main-content');
  scrollPositions.set(state.activeTab, scroller.scrollTop);
  state.activeTab = tabId;

  document.querySelectorAll('.sidebar-nav-item').forEach((btn, i) => {
    const isActive = btn.dataset.tab === tabId;
    if (isActive) btn.parentNode.style.setProperty('--tab', i); // the gold line slides there
    btn.classList.toggle('active', isActive);
    if (isActive) btn.setAttribute('aria-current', 'page');
    else btn.removeAttribute('aria-current');
  });

  document.querySelectorAll('.tab-view').forEach((view) => {
    view.classList.toggle('active', view.id === `view-${tabId}`);
  });
  scroller.scrollTop = scrollPositions.get(tabId) ?? 0;

  emit('tab', tabId);
  return true;
}

export function toggleTheme() {
  if (state.theme === 'dark') {
    document.documentElement.classList.add('light-theme');
    state.theme = 'light';
  } else {
    document.documentElement.classList.remove('light-theme');
    state.theme = 'dark';
  }
  localStorage.setItem('plexboardTheme', state.theme);
  updateThemeToggleIcon();
  emit('theme', state.theme);
}

const SUN_ICON = `
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <circle cx="12" cy="12" r="5"></circle>
    <line x1="12" y1="1" x2="12" y2="3"></line>
    <line x1="12" y1="21" x2="12" y2="23"></line>
    <line x1="4.22" y1="4.22" x2="5.64" y2="5.64"></line>
    <line x1="18.36" y1="18.36" x2="19.78" y2="19.78"></line>
    <line x1="1" y1="12" x2="3" y2="12"></line>
    <line x1="21" y1="12" x2="23" y2="12"></line>
    <line x1="4.22" y1="19.78" x2="5.64" y2="18.36"></line>
    <line x1="18.36" y1="5.64" x2="19.78" y2="4.22"></line>
  </svg>`;

const MOON_ICON = `
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path>
  </svg>`;

/** The toggle shows the sun in the light theme and the moon in the dark one. */
export function updateThemeToggleIcon() {
  const btn = document.getElementById('themeToggleBtn');
  renderInto(trusted(state.theme === 'light' ? SUN_ICON : MOON_ICON), btn);
}

/** A colour for a user, the same every time. */
export function getAvatarColor(username) {
  if (!username) username = 'Unknown';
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
