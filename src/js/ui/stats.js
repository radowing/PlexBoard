import { state, STATS_DAYS } from '../state.js';
import { getPlexHeaders, fetchDevices, ensureAccountsMapLoaded, resolveAccountName, fetchMissingDurations, getItemDuration } from '../api.js';
import { formatStatsDuration, normalizePlatform } from '../utils.js';

export async function fetchStatsTab(force = false) {
  if (state.connectionStatus !== 'connected') return;
  if (!force && state.statsLoaded) return; 

  await fetchDevices();

  const overlay  = document.getElementById('statsLoadingOverlay');
  const errBanner = document.getElementById('statsErrorBanner');
  overlay.style.display = 'flex';
  errBanner.style.display = 'none';

  await ensureAccountsMapLoaded();

  const cutoffSec = Math.floor(Date.now() / 1000) - STATS_DAYS * 86400;

  try {
    let allHistory = [];
    let start = 0;
    const pageSize = 500;
    let totalSize = Infinity;

    while (start < totalSize) {
      const res = await fetch(
        `${state.plexUrl}/status/sessions/history/all?sort=viewedAt:desc&X-Plex-Container-Start=${start}&X-Plex-Container-Size=${pageSize}&X-Plex-Token=${state.plexToken}`,
        { headers: getPlexHeaders() }
      );
      if (!res.ok) throw new Error('API_ERROR');
      const data = await res.json();
      const mc = data.MediaContainer;
      totalSize = parseInt(mc.totalSize || mc.size || 0);
      const records = mc.Metadata || [];
      if (records.length === 0) break;

      const oldest = records[records.length - 1];
      allHistory = allHistory.concat(records);
      if (oldest.viewedAt && oldest.viewedAt < cutoffSec) break;

      start += pageSize;
    }

    const history = allHistory.filter(r => r.viewedAt && r.viewedAt >= cutoffSec);
    const statsRatingKeys = history.map(h => h.ratingKey);
    await fetchMissingDurations(statsRatingKeys);

    const totalPlays = history.length;
    let totalDurationSec = 0;
    const userPlays    = {}; 
    const titlePlays   = {}; 
    const contentType  = { movie: 0, episode: 0, track: 0, other: 0 };
    const playMethod   = { direct: 0, stream: 0, transcode: 0 };
    const dayBuckets   = {}; 
    const dayDuration  = {}; 
    const hourBuckets  = new Array(24).fill(0); 
    const platformCounts = {}; 
    const uniqueTitles = new Set();

    const dayLabels = [];
    const dayCounts = [];
    for (let i = STATS_DAYS - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = d.toISOString().slice(0, 10);
      dayLabels.push(d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
      dayBuckets[key] = 0;
    }

    for (const r of history) {
      const durSec = getItemDuration(r);
      totalDurationSec += durSec;

      const user = resolveAccountName(r);
      if (!userPlays[user]) userPlays[user] = { plays: 0, durationSec: 0 };
      userPlays[user].plays++;
      userPlays[user].durationSec += durSec;

      let titleKey = r.ratingKey || r.title || 'unknown';
      let displayTitle = r.title || 'Unknown';
      if (r.type === 'episode') {
        displayTitle = r.grandparentTitle || displayTitle;
        titleKey = r.grandparentRatingKey || r.grandparentTitle || titleKey;
      }
      if (!titlePlays[titleKey]) titlePlays[titleKey] = { title: displayTitle, type: r.type || 'other', plays: 0 };
      titlePlays[titleKey].plays++;
      uniqueTitles.add(titleKey);

      if (r.type === 'movie') contentType.movie++;
      else if (r.type === 'episode') contentType.episode++;
      else if (r.type === 'track') contentType.track++;
      else contentType.other++;

      const td = (r.transcodeDecision || '').toLowerCase();
      if (td === 'transcode') playMethod.transcode++;
      else if (td === 'copy' || td === 'directstream') playMethod.stream++;
      else playMethod.direct++; 

      const deviceObj = state.devicesMap[r.deviceID];
      const plat = deviceObj
        ? (deviceObj.platform || 'Unknown')
        : normalizePlatform(r.platform, r.player, r.device);
      platformCounts[plat] = (platformCounts[plat] || 0) + 1;

      if (r.viewedAt) {
        const dateKey = new Date(r.viewedAt * 1000).toISOString().slice(0, 10);
        if (dayBuckets[dateKey] !== undefined) {
          dayBuckets[dateKey]++;
          dayDuration[dateKey] = (dayDuration[dateKey] || 0) + durSec;
        }
        const hr = new Date(r.viewedAt * 1000).getHours();
        hourBuckets[hr]++;
      }
    }
    
    const avgDurationPerDay = [];
    for (const key of Object.keys(dayBuckets)) {
      dayCounts.push(dayBuckets[key]);
      const totalSec = dayDuration[key] || 0;
      avgDurationPerDay.push(parseFloat((totalSec / 3600).toFixed(1)));
    }

    const topUsers = Object.entries(userPlays)
      .sort((a, b) => b[1].plays - a[1].plays)
      .slice(0, 7);

    const topTitles = Object.values(titlePlays)
      .sort((a, b) => b.plays - a.plays)
      .slice(0, 10);

    const topPlatforms = Object.entries(platformCounts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6);

    const avgDaily = STATS_DAYS > 0 ? (totalPlays / STATS_DAYS).toFixed(1) : '0';

    document.getElementById('statsKpiPlays').textContent     = totalPlays.toLocaleString();
    document.getElementById('statsKpiWatchTime').textContent = formatStatsDuration(totalDurationSec);
    document.getElementById('statsKpiUsers').textContent     = Object.keys(userPlays).length;
    document.getElementById('statsKpiTitles').textContent    = uniqueTitles.size.toLocaleString();
    document.getElementById('statsKpiAvgDaily').textContent  = avgDaily;

    state.statsAggregated = {
      dayLabels, dayCounts, topUsers, totalPlays,
      contentType, playMethod,
      avgDurationPerDay, hourBuckets, topTitles, topPlatforms
    };
    renderStatsCharts();

    const tl = document.getElementById('statsTitlesList');
    if (topTitles.length === 0) {
      tl.innerHTML = `<div class="empty-state"><span>No data</span></div>`;
    } else {
      const maxTitlePlays = topTitles[0].plays;
      const typeIcon = { movie: '🎬', episode: '📺', track: '🎵', other: '📁' };
      tl.innerHTML = topTitles.map((t, i) => {
        const pct = maxTitlePlays > 0 ? Math.round((t.plays / maxTitlePlays) * 100) : 0;
        const icon = typeIcon[t.type] || '📁';
        return `
          <div class="stats-title-row">
            <span class="stats-title-rank">${i + 1}</span>
            <span class="stats-title-name" title="${t.title}">${t.title}</span>
            <span class="stats-title-type">${icon}</span>
            <div class="stats-title-bar-wrap"><div class="stats-title-bar" style="width:${pct}%"></div></div>
            <span class="stats-title-plays">${t.plays}×</span>
          </div>
        `;
      }).join('');
    }

    renderStatsHeatmap(hourBuckets);

    state.statsLoaded = true;
    overlay.style.display = 'none';

  } catch (err) {
    console.error('fetchStatsTab failed:', err);
    overlay.style.display = 'none';
    errBanner.style.display = 'block';
  }
}

export function renderStatsCharts() {
  if (!state.statsAggregated) return;
  const { dayLabels, dayCounts, contentType, playMethod, totalPlays,
           avgDurationPerDay, topPlatforms } = state.statsAggregated;

  const isLight     = document.body.classList.contains('light-theme');
  const gridColor   = isLight ? 'rgba(0,0,0,0.05)'   : 'rgba(255,255,255,0.05)';
  const labelColor  = getComputedStyle(document.body).getPropertyValue('--text-muted').trim() || '#888888';
  const chartFont   = { family: "'Geist', 'Inter', sans-serif" };

  const playsCtx = document.getElementById('statsPlaysChart');
  if (playsCtx) {
    if (state.statsPlaysChartInstance) { state.statsPlaysChartInstance.destroy(); state.statsPlaysChartInstance = null; }
    state.statsPlaysChartInstance = new Chart(playsCtx, {
      type: 'bar',
      data: {
        labels: dayLabels,
        datasets: [{
          label: 'Plays',
          data: dayCounts,
          backgroundColor: 'rgba(229,160,13,0.75)',
          borderRadius: 4,
          borderSkipped: false
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: ctx => `${ctx.raw} play${ctx.raw !== 1 ? 's' : ''}`
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              color: labelColor,
              font: { ...chartFont, size: 10 },
              maxRotation: 45,
              autoSkip: true,
              autoSkipPadding: 20
            }
          },
          y: {
            grid: { color: gridColor },
            ticks: { precision: 0, color: labelColor, font: { ...chartFont, size: 10 } },
            beginAtZero: true,
            grace: '10%'
          }
        }
      }
    });
  }

  const typeCtx = document.getElementById('statsContentTypeChart');
  if (typeCtx) {
    if (state.statsContentTypeChartInstance) { state.statsContentTypeChartInstance.destroy(); state.statsContentTypeChartInstance = null; }
    const rawTypeLabels = ['Movies', 'TV Episodes', 'Music', 'Other'];
    const rawTypeData   = [contentType.movie, contentType.episode, contentType.track, contentType.other];
    const cs = getComputedStyle(document.body);
    const rawTypeColors = [
      cs.getPropertyValue('--accent').trim() || '#e5a00d',
      cs.getPropertyValue('--success-fg').trim() || '#4caf7d',
      '#9c6fe4',
      cs.getPropertyValue('--text-muted').trim() || '#888888'
    ];
    const typeLabels = [], typeData = [], typeColors = [];
    rawTypeLabels.forEach((l, i) => {
      if (rawTypeData[i] > 0) {
        typeLabels.push(l); typeData.push(rawTypeData[i]); typeColors.push(rawTypeColors[i]);
      }
    });
    if (typeData.length === 0) { typeLabels.push('No data'); typeData.push(1); typeColors.push('var(--divider)'); }
    state.statsContentTypeChartInstance = new Chart(typeCtx, {
      type: 'doughnut',
      data: {
        labels: typeLabels,
        datasets: [{ data: typeData, backgroundColor: typeColors, borderWidth: 0, hoverOffset: 6 }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '70%',
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: ctx => {
                const val = ctx.raw;
                const pct = totalPlays > 0 ? ((val / totalPlays) * 100).toFixed(1) : 0;
                return `${ctx.label}: ${val} (${pct}%)`;
              }
            }
          }
        }
      }
    });
    
    const legendEl = document.getElementById('statsContentLegend');
    if (legendEl) {
      legendEl.innerHTML = typeLabels.map((lbl, i) => {
        const val = typeData[i];
        const pct = totalPlays > 0 ? ((val / totalPlays) * 100).toFixed(1) : '0.0';
        return `
          <div class="stats-legend-item">
            <span class="stats-legend-dot" style="background:${typeColors[i]}"></span>
            <span class="stats-legend-label">${lbl}</span>
            <span class="stats-legend-val">${val} <span class="text-muted" style="font-weight:400">(${pct}%)</span></span>
          </div>
        `;
      }).join('');
    }
  }
  
  const durCtx = document.getElementById('statsAvgDurationChart');
  if (durCtx) {
    if (state.statsAvgDurationChartInstance) { state.statsAvgDurationChartInstance.destroy(); state.statsAvgDurationChartInstance = null; }
    state.statsAvgDurationChartInstance = new Chart(durCtx, {
      type: 'line',
      data: {
        labels: dayLabels,
        datasets: [{
          label: 'Watch Time (hours)',
          data: avgDurationPerDay,
          borderColor: '#9c6fe4',
          backgroundColor: 'rgba(156,111,228,0.08)',
          borderWidth: 2,
          tension: 0.35,
          fill: true,
          pointRadius: 0,
          pointHoverRadius: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: { label: ctx => `${ctx.raw} hr${ctx.raw !== 1 ? 's' : ''}` }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: labelColor, font: { ...chartFont, size: 10 }, maxRotation: 45, autoSkip: true, autoSkipPadding: 20 }
          },
          y: {
            grid: { color: gridColor },
            ticks: { color: labelColor, font: { ...chartFont, size: 10 } },
            beginAtZero: true,
            grace: '10%'
          }
        }
      }
    });
  }

  const platCtx = document.getElementById('statsPlatformChart');
  if (platCtx && topPlatforms.length > 0) {
    if (state.statsPlatformChartInstance) { state.statsPlatformChartInstance.destroy(); state.statsPlatformChartInstance = null; }
    const csPlat = getComputedStyle(document.body);
    const platPalette = [
      csPlat.getPropertyValue('--accent').trim() || '#e5a00d',
      csPlat.getPropertyValue('--success-fg').trim() || '#4caf7d',
      '#9c6fe4',
      csPlat.getPropertyValue('--error-fg').trim() || '#e05252',
      '#3b9dd2',
      '#f0a500'
    ];
    const platLabels = topPlatforms.map(([p]) => p);
    const platData   = topPlatforms.map(([, c]) => c);
    const platColors = platLabels.map((_, i) => platPalette[i % platPalette.length]);
    
    state.statsPlatformChartInstance = new Chart(platCtx, {
      type: 'doughnut',
      data: {
        labels: platLabels,
        datasets: [{ data: platData, backgroundColor: platColors, borderWidth: 0, hoverOffset: 6 }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '70%',
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label: ctx => {
                const val = ctx.raw;
                const pct = totalPlays > 0 ? ((val / totalPlays) * 100).toFixed(1) : 0;
                return `${ctx.label}: ${val} (${pct}%)`;
              }
            }
          }
        }
      }
    });
    
    const pLeg = document.getElementById('statsPlatformLegend');
    if (pLeg) {
      pLeg.innerHTML = platLabels.map((lbl, i) => {
        const val = platData[i];
        const pct = totalPlays > 0 ? ((val / totalPlays) * 100).toFixed(1) : '0.0';
        return `
          <div class="stats-legend-item">
            <span class="stats-legend-dot" style="background:${platColors[i]}"></span>
            <span class="stats-legend-label">${lbl}</span>
            <span class="stats-legend-val">${val} <span class="text-muted" style="font-weight:400">(${pct}%)</span></span>
          </div>
        `;
      }).join('');
    }
  } else if (platCtx) {
    platCtx.parentElement.innerHTML = '<div class="empty-state"><span>No platform data</span></div>';
    const pLeg = document.getElementById('statsPlatformLegend');
    if (pLeg) pLeg.innerHTML = '';
  }
}

export function rebuildStatsCharts() {
  if (state.statsPlaysChartInstance) { state.statsPlaysChartInstance.destroy(); state.statsPlaysChartInstance = null; }
  if (state.statsContentTypeChartInstance) { state.statsContentTypeChartInstance.destroy(); state.statsContentTypeChartInstance = null; }
  if (state.statsAvgDurationChartInstance) { state.statsAvgDurationChartInstance.destroy(); state.statsAvgDurationChartInstance = null; }
  if (state.statsPlatformChartInstance) { state.statsPlatformChartInstance.destroy(); state.statsPlatformChartInstance = null; }
  renderStatsCharts();
  if (state.statsAggregated && state.statsAggregated.hourBuckets) {
    renderStatsHeatmap(state.statsAggregated.hourBuckets);
  }
}

export function renderStatsHeatmap(hourBuckets) {
  const hm = document.getElementById('statsHeatmap');
  const hml = document.getElementById('statsHeatmapLegend');
  if (!hm) return;

  const maxH = Math.max(...hourBuckets, 1);
  const cs = getComputedStyle(document.body);
  const baseRgb = cs.getPropertyValue('--accent-rgb').trim() || '229, 160, 13'; // fallback to gold

  let html = '';
  for (let i = 0; i < 24; i++) {
    const plays = hourBuckets[i];
    const intensity = plays / maxH;
    
    let alpha = 0.05 + (intensity * 0.95);
    if (plays === 0) alpha = 0.03; 
    
    const color = `rgba(${baseRgb}, ${alpha})`;
    
    let hourLabel = i === 0 ? '12am' : i < 12 ? `${i}am` : i === 12 ? '12pm' : `${i-12}pm`;
    const tip = `${hourLabel}: ${plays} play${plays!==1?'s':''}`;
    
    html += `<div class="stats-heatmap-cell" style="background-color: ${color}" title="${tip}"></div>`;
  }
  hm.innerHTML = html;

  if (hml) {
    hml.style.background = `linear-gradient(to right, rgba(${baseRgb}, 0.03), rgba(${baseRgb}, 1))`;
  }
}
