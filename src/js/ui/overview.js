// ── OVERVIEW TAB MODULE ───────────────────────────────────────────────────────
// Initialises and updates the bandwidth chart, fetches live session stats,
// and manages the connection error / retry UI.

import { Chart } from '../chartSetup.js';
import { state } from '../state.js';
import { ensureAccountsMapLoaded } from '../api.js';
import { setVisible } from './core.js';
import { serverGet, PlexHttpError } from '../http.js';
import { renderActiveSessions, startProgressInterpolation } from './sessions.js';

/** Font family applied to all Chart.js axes / legends in this module. */
const CHART_FONT = "'Geist Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

/** Give up on a /status/sessions request after this long, so polling can't stall. */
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

/** The x-axis label for a bandwidth sample: 24-hour time with seconds. */
function bandwidthLabel(date) {
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/**
 * Fill the bandwidth chart with earlier samples, oldest first, so it doesn't
 * start empty. Used by the demo, which can say what its streams used before.
 * @param {{ time: number, lanKbps: number, wanKbps: number }[]} samples
 */
export function seedBandwidthHistory(samples) {
  const { labels, lan, wan } = state.bandwidthData;
  samples.slice(-labels.length).forEach((s, i) => {
    labels[i] = bandwidthLabel(new Date(s.time));
    lan[i] = parseFloat((s.lanKbps / 1000).toFixed(2));
    wan[i] = parseFloat((s.wanKbps / 1000).toFixed(2));
  });
}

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
 * The chart gets a new point only from the poll timer (`sample`), so it moves
 * in step with the refresh ring. Refreshes in between (a Plex notification)
 * update the sessions and KPIs but leave the chart alone.
 *
 * Handles:
 *  - 401 Unauthorized → 'unauthorized' event: sign out, show the setup modal.
 *  - Other errors     → shows the CORS/connection warning banner.
 */
export async function fetchLatestStats({ sample = true } = {}) {
  if (state.connectionStatus !== 'connected') return;
  // A poll that finds a request still running lets that request's answer be
  // its chart point (on time), instead of stacking up another request.
  if (sample) state.bandwidthSamplePending = true;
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
  try {
    // No retries: the next poll is the retry. A 401 signs the user out (main.js).
    const data = await serverGet('/status/sessions', null, {
      timeoutMs: SESSIONS_TIMEOUT_MS,
      retries: 0,
      expireOn401: true,
    });
    setVisible(state.DOM.globalCorsWarning, false);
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

    if (state.bandwidthSamplePending) {
      state.bandwidthSamplePending = false;
      addBandwidthPoint(totalLanBw, totalWanBw);
    }

    state.allSessions = sessions;
    renderActiveSessions(sessions);
    startProgressInterpolation(sessions);
  } catch (err) {
    if (err instanceof PlexHttpError && err.status === 401) return;
    console.error('Fetch stats failed:', err);
    state.DOM.statusDot.className = 'status-dot red';
    setVisible(state.DOM.globalCorsWarning, true);
    startRetryCountdown();
  }
}

/**
 * Add one point (total kbps on the LAN and over the WAN) to the bandwidth
 * chart's ring buffer and redraw it.
 * @param {number} totalLanBw
 * @param {number} totalWanBw
 */
function addBandwidthPoint(totalLanBw, totalWanBw) {
  const nowLabel = bandwidthLabel(new Date());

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
}

// ── Error Retry UI ────────────────────────────────────────────────────────────

/**
 * Start a countdown in the CORS warning banner showing when the next
 * auto-retry will fire. Only starts one timer at a time.
 */
function startRetryCountdown() {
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
function updateRetryLabel() {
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
  setVisible(state.DOM.globalCorsWarning, false);
  fetchLatestStats();
}
