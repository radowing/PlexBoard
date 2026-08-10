import { state } from '../state.js';
import { getPlexHeaders } from '../api.js';
import { renderActiveSessions, startProgressInterpolation } from './sessions.js';
import { showSetupModal } from '../auth.js';

export function initBandwidthChart() {
  const ctx = document.getElementById('bandwidthChart');
  if (!ctx) return;

  const isLight = document.body.classList.contains('light-theme');
  const gridColor = isLight ? 'rgba(0, 0, 0, 0.05)' : 'rgba(255, 255, 255, 0.05)';
  const labelColor = getComputedStyle(document.body).getPropertyValue('--text-muted').trim() || '#888888';

  if (state.bandwidthChartInstance) {
    state.bandwidthChartInstance.options.scales.x.grid.color = gridColor;
    state.bandwidthChartInstance.options.scales.y.grid.color = gridColor;
    state.bandwidthChartInstance.options.scales.x.ticks.color = labelColor;
    state.bandwidthChartInstance.options.scales.y.ticks.color = labelColor;
    state.bandwidthChartInstance.update();
    return;
  }

  // NOTE: Chart is global from CDN
  state.bandwidthChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: state.bandwidthData.labels,
      datasets: [
        {
          label: 'LAN Bandwidth',
          data: state.bandwidthData.lan,
          borderColor: getComputedStyle(document.body).getPropertyValue('--success-fg').trim() || '#4caf7d',
          backgroundColor: 'rgba(76, 175, 125, 0.05)',
          borderWidth: 2,
          tension: 0.3,
          fill: true,
          pointRadius: 0,
          pointHoverRadius: 4
        },
        {
          label: 'WAN Bandwidth',
          data: state.bandwidthData.wan,
          borderColor: getComputedStyle(document.body).getPropertyValue('--accent').trim() || '#e5a00d',
          backgroundColor: 'rgba(229, 160, 13, 0.05)',
          borderWidth: 2,
          tension: 0.3,
          fill: true,
          pointRadius: 0,
          pointHoverRadius: 4
        }
      ]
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
            font: { family: "'Geist', 'Inter', sans-serif", size: 11 }
          }
        },
        tooltip: {
          enabled: false
        }
      },
      scales: {
        x: {
          grid: { color: gridColor },
          ticks: {
            color: labelColor,
            maxRotation: 0,
            autoSkip: true,
            autoSkipPadding: 40,
            font: { family: "'Geist', 'Inter', sans-serif", size: 10 }
          }
        },
        y: {
          grid: { color: gridColor },
          ticks: {
            color: labelColor,
            font: { family: "'Geist', 'Inter', sans-serif", size: 10 }
          },
          title: {
            display: true,
            text: 'Mbps',
            color: labelColor,
            font: { family: "'Geist', 'Inter', sans-serif", size: 10 }
          },
          beginAtZero: true
        }
      }
    }
  });
}

export async function fetchLatestStats() {
  if (state.connectionStatus !== 'connected') return;

  const { ensureAccountsMapLoaded } = await import('../api.js');
  await ensureAccountsMapLoaded();

  try {
    const res = await fetch(`${state.plexUrl}/status/sessions?X-Plex-Token=${state.plexToken}`, {
      headers: getPlexHeaders()
    });

    if (!res.ok) {
      if (res.status === 401) {
        state.connectionStatus = 'disconnected';
        state.DOM.statusDot.className = 'status-dot red';
        showSetupModal();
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
      const bw = session.Session ? parseInt(session.Session.bandwidth || 0) : 0;
      const isLocal = session.Session && session.Session.location === 'lan';
      if (isLocal) {
        totalLanBw += bw;
      } else {
        totalWanBw += bw;
      }

      if (session.TranscodeSession) {
        const ts = session.TranscodeSession;
        if (ts.videoDecision === 'transcode' || ts.audioDecision === 'transcode') {
          transcodeCount++;
        }
      }
    }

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

    const nowLabel = new Date().toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    });
    
    const lanMbps = parseFloat((totalLanBw / 1000).toFixed(2));
    const wanMbps = parseFloat((totalWanBw / 1000).toFixed(2));

    const nullIdx = state.bandwidthData.lan.indexOf(null);
    if (nullIdx !== -1) {
      state.bandwidthData.labels[nullIdx] = nowLabel;
      state.bandwidthData.lan[nullIdx] = lanMbps;
      state.bandwidthData.wan[nullIdx] = wanMbps;
    } else {
      state.bandwidthData.labels.push(nowLabel);
      state.bandwidthData.lan.push(lanMbps);
      state.bandwidthData.wan.push(wanMbps);

      state.bandwidthData.labels.shift();
      state.bandwidthData.lan.shift();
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
  }
}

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

export function updateRetryLabel() {
  state.DOM.retryCountdown.textContent = state.retryCountdown > 0
    ? `Auto-retry in ${state.retryCountdown}s`
    : '';
}

export function retryConnection() {
  if (state.retryTimer) { clearInterval(state.retryTimer); state.retryTimer = null; }
  state.DOM.retryCountdown.textContent = '';
  state.DOM.globalCorsWarning.style.display = 'none';
  fetchLatestStats();
}
