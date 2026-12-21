// ── OVERVIEW TAB MODULE ───────────────────────────────────────────────────────
// Initialises and updates the bandwidth chart, fetches live session stats,
// and manages the connection error / retry UI.

import { Chart } from '../chart.js';
import { state } from '../state.js';
import { getPlexHeaders, ensureAccountsMapLoaded } from '../api.js';
import { renderActiveSessions, startProgressInterpolation } from './sessions.js';
import { showSetupModal } from '../auth.js';
import { setFeedbackMessage } from './core.js';

/** Font family applied to all Chart.js axes / legends in this module. */
const CHART_FONT = "'Geist Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

/** Give up on a /status/sessions request after this long. */
const SESSIONS_TIMEOUT_MS = 10000;

// ── Internal helper ───────────────────────────────────────────────────────────

/**
 * Read a CSS custom property value from the document body.
 * @param {string} prop - e.g. '--accent'
 * @returns {string}
 */
function cssVar(prop) {
  return getComputedStyle(document.body).getPropertyValue(prop).trim();
}

// ── Bandwidth Chart ───────────────────────────────────────────────────────────

/**
 * Initialise the LAN / WAN bandwidth line chart.
 * If an instance already exists, only its theme-dependent colors are updated.
 */
export function initBandwidthChart() {
  const ctx = document.getElementById('bandwidthChart');
  if (!ctx) return;

  const isLight = document.body.classList.contains('light-theme');
  const gridColor = isLight ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)';
  const labelColor = cssVar('--text-muted') || '#888888';

  // On theme toggle only recolour without destroying/recreating the instance.
  if (state.bandwidthChartInstance) {
    state.bandwidthChartInstance.options.scales.x.grid.color = gridColor;
    state.bandwidthChartInstance.options.scales.y.grid.color = gridColor;
    state.bandwidthChartInstance.options.scales.x.ticks.color = labelColor;
    state.bandwidthChartInstance.options.scales.y.ticks.color = labelColor;
    state.bandwidthChartInstance.update();
    return;
  }

  // Colors are read from CSS vars so light/dark toggle works automatically.
  const lanColor = cssVar('--success-fg') || '#4ade80';
  const wanColor = cssVar('--accent') || '#e5a00d';

  // NOTE: Chart is loaded from the CDN and is available as a global.
  state.bandwidthChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: state.bandwidthData.labels,
      datasets: [
        {
          label: 'LAN Bandwidth',
          data: state.bandwidthData.lan,
          borderColor: lanColor,
          backgroundColor: `rgba(${cssVar('--success-rgb') || '74, 222, 128'}, 0.05)`,
          borderWidth: 2,
          tension: 0.3,
          fill: true,
          pointRadius: 0,
          pointHoverRadius: 4,
        },
        {
          label: 'WAN Bandwidth',
          data: state.bandwidthData.wan,
          borderColor: wanColor,
          backgroundColor: `rgba(${cssVar('--accent-rgb') || '229, 160, 13'}, 0.05)`,
          borderWidth: 2,
          tension: 0.3,
          fill: true,
          pointRadius: 0,
          pointHoverRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: {
          display: true,
          labels: {
            color: labelColor,
            font: { family: CHART_FONT, size: 11 },
          },
        },
        tooltip: { enabled: false },
      },
      scales: {
        x: {
          grid: { color: gridColor },
          ticks: {
            color: labelColor,
            maxRotation: 0,
            autoSkip: true,
            autoSkipPadding: 40,
            font: { family: CHART_FONT, size: 10 },
          },
        },
        y: {
          grid: { color: gridColor },
          ticks: {
            color: labelColor,
            font: { family: CHART_FONT, size: 10 },
          },
          title: {
            display: true,
            text: 'Mbps',
            color: labelColor,
            font: { family: CHART_FONT, size: 10 },
          },
          beginAtZero: true,
        },
      },
    },
  });
}

// ── Live Stats Fetch ──────────────────────────────────────────────────────────

/**
 * Fetch the current playback sessions from Plex, update KPI cards,
 * advance the bandwidth chart, and re-render session cards.
 *
 * Handles:
 *  - 401 Unauthorized → disconnects and shows the setup modal.
 *  - Other errors     → shows the CORS/connection warning banner.
 */
export async function fetchLatestStats() {
  if (state.connectionStatus !== 'connected') return;
  // The poll timer fires on schedule whether or not the last request has
  // answered. On a slow or relayed connection, skip this tick rather than
  // stacking up requests.
  if (state.sessionsFetchInFlight) return;
  state.sessionsFetchInFlight = true;

  try {
    await ensureAccountsMapLoaded();
    await fetchSessions();
  } finally {
    state.sessionsFetchInFlight = false;
  }
}

/** The body of fetchLatestStats; split out so the in-flight flag always clears. */
async function fetchSessions() {
  // Abort a request that hangs, so the in-flight guard can't block polling forever.
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), SESSIONS_TIMEOUT_MS);

  try {
    const res = await fetch(`${state.plexUrl}/status/sessions?X-Plex-Token=${state.plexToken}`, {
      headers: getPlexHeaders(),
      signal: controller.signal,
    });

    if (!res.ok) {
      if (res.status === 401) {
        // The stored server token is no longer valid. Forget it, otherwise
        // every reload would fast-boot with it and fail again.
        state.connectionStatus = 'disconnected';
        state.DOM.statusDot.className = 'status-dot red';
        localStorage.removeItem('plexUrl');
        localStorage.removeItem('plexToken');
        showSetupModal();
        setFeedbackMessage(
          document.getElementById('setupFeedback'),
          'Your Plex session has expired. Sign in again to continue.',
          'error',
        );
        return;
      }
      throw new Error('API_ERROR');
    }

    const data = await res.json();
    state.DOM.globalCorsWarning.style.display = 'none';
    state.DOM.statusDot.className = 'status-dot green';

    const sessions = data.MediaContainer.Metadata || [];
    const activeCount = sessions.length;

    let transcodeCount = 0;
    let totalLanBw = 0;
    let totalWanBw = 0;

    for (const session of sessions) {
      const bw = session.Session ? parseInt(session.Session.bandwidth || 0, 10) : 0;
      const isLocal = session.Session && session.Session.location === 'lan';
      if (isLocal) totalLanBw += bw;
      else totalWanBw += bw;

      if (session.TranscodeSession) {
        const ts = session.TranscodeSession;
        if (ts.videoDecision === 'transcode' || ts.audioDecision === 'transcode') {
          transcodeCount++;
        }
      }
    }

    // Only write to the DOM when the displayed value actually changes.
    if (state.DOM.kpiActiveStreams.textContent !== String(activeCount)) {
      state.DOM.kpiActiveStreams.textContent = activeCount;
      state.DOM.kpiActiveStreams.classList.toggle('accented', activeCount > 0);
    }
    if (state.DOM.kpiTranscoding.textContent !== String(transcodeCount)) {
      state.DOM.kpiTranscoding.textContent = transcodeCount;
      state.DOM.kpiTranscoding.classList.toggle('warning', transcodeCount > 0);
    }
    if (state.DOM.kpiServerVersion.textContent !== state.serverVersion) {
      state.DOM.kpiServerVersion.textContent = state.serverVersion;
    }

    // Bandwidth ring-buffer.
    const nowLabel = new Date().toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    });

    const lanMbps = parseFloat((totalLanBw / 1000).toFixed(2));
    const wanMbps = parseFloat((totalWanBw / 1000).toFixed(2));

    const nullIdx = state.bandwidthData.lan.indexOf(null);
    if (nullIdx !== -1) {
      // Still filling the initial null-padded buffer.
      state.bandwidthData.labels[nullIdx] = nowLabel;
      state.bandwidthData.lan[nullIdx] = lanMbps;
      state.bandwidthData.wan[nullIdx] = wanMbps;
    } else {
      // Shift the ring buffer forward.
      state.bandwidthData.labels.push(nowLabel);
      state.bandwidthData.labels.shift();
      state.bandwidthData.lan.push(lanMbps);
      state.bandwidthData.lan.shift();
      state.bandwidthData.wan.push(wanMbps);
      state.bandwidthData.wan.shift();
    }

    if (state.activeTab === 'overview') {
      if (!state.bandwidthChartInstance) {
        initBandwidthChart();
      } else {
        state.bandwidthChartInstance.update('none');
      }
    }

    state.allSessions = sessions;
    renderActiveSessions(sessions);
    startProgressInterpolation(sessions);

    state.secondsSinceUpdate = 0;
  } catch (err) {
    console.error('Fetch stats failed:', err);
    state.DOM.statusDot.className = 'status-dot red';
    state.DOM.globalCorsWarning.style.display = 'block';
    startRetryCountdown();
  } finally {
    clearTimeout(timeoutId);
  }
}

// ── Error Retry UI ────────────────────────────────────────────────────────────

/**
 * Start a countdown in the CORS warning banner showing when the next
 * auto-retry will fire. Only starts one timer at a time.
 */
export function startRetryCountdown() {
  if (state.retryTimer) return;
  state.retryCountdown = state.pollingInterval > 0 ? Math.round(state.pollingInterval / 1000) : 30;
  updateRetryLabel();
  state.retryTimer = setInterval(() => {
    state.retryCountdown--;
    updateRetryLabel();
    if (state.retryCountdown <= 0) {
      clearInterval(state.retryTimer);
      state.retryTimer = null;
      state.DOM.retryCountdown.textContent = '';
    }
  }, 1000);
}

/** Refresh the retry countdown label in the DOM. */
export function updateRetryLabel() {
  state.DOM.retryCountdown.textContent =
    state.retryCountdown > 0 ? `Auto-retry in ${state.retryCountdown}s` : '';
}

/** Manually trigger a reconnection attempt from the CORS warning banner. */
export function retryConnection() {
  if (state.retryTimer) {
    clearInterval(state.retryTimer);
    state.retryTimer = null;
  }
  state.DOM.retryCountdown.textContent = '';
  state.DOM.globalCorsWarning.style.display = 'none';
  fetchLatestStats();
}
