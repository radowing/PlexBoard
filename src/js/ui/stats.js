// ── STATS TAB MODULE ──────────────────────────────────────────────────────────
// Fetches and aggregates watch-history data for the Stats tab.
// Chart rendering lives in ./charts.js so this file stays focused on data.

import { state, STATS_DAYS } from '../state.js';
import {
  getPlexHeaders,
  fetchDevices,
  ensureAccountsMapLoaded,
  resolveAccountName,
  fetchMissingDurations,
  getItemDuration,
} from '../api.js';
import { formatStatsDuration, normalizePlatform, escapeHtml } from '../utils.js';
import { aggregateStats } from '../statsAggregate.js';
import { renderStatsCharts, rebuildStatsCharts, renderStatsHeatmap } from './charts.js';
import { getContentIcon } from './icons.js';

// Re-export so callers that imported rebuildStatsCharts from this file don't break.
export { rebuildStatsCharts };

/**
 * Fetch and aggregate the last `STATS_DAYS` days of watch history, then
 * populate all KPI indicators and kick off chart rendering.
 *
 * @param {boolean} [force=false] - When true, re-fetches even if data is cached.
 */
export async function fetchStatsTab(force = false) {
  if (state.connectionStatus !== 'connected') return;
  if (!force && state.statsLoaded) return;

  await fetchDevices();

  const overlay = document.getElementById('statsLoadingOverlay');
  const errBanner = document.getElementById('statsErrorBanner');
  overlay.style.display = 'flex';
  errBanner.style.display = 'none';

  await ensureAccountsMapLoaded();

  // Only include entries newer than the configured look-back window.
  const cutoffSec = Math.floor(Date.now() / 1000) - STATS_DAYS * 86400;

  try {
    // ── 1. Paginate through full history ─────────────────────────────────────
    let allHistory = [];
    let start = 0;
    const pageSize = 500;
    let totalSize = Infinity;

    while (start < totalSize) {
      const res = await fetch(
        `${state.plexUrl}/status/sessions/history/all?sort=viewedAt:desc` +
          `&X-Plex-Container-Start=${start}&X-Plex-Container-Size=${pageSize}` +
          `&X-Plex-Token=${state.plexToken}`,
        { headers: getPlexHeaders() },
      );
      if (!res.ok) throw new Error('API_ERROR');

      const data = await res.json();
      const mc = data.MediaContainer;
      totalSize = parseInt(mc.totalSize || mc.size || 0, 10);
      const records = mc.Metadata || [];
      if (records.length === 0) break;

      allHistory = allHistory.concat(records);

      // Stop early if we've reached entries older than the cutoff.
      const oldest = records[records.length - 1];
      if (oldest.viewedAt && oldest.viewedAt < cutoffSec) break;

      start += pageSize;
    }

    const history = allHistory.filter((r) => r.viewedAt && r.viewedAt >= cutoffSec);

    // ── 2. Resolve missing durations ─────────────────────────────────────────
    const statsRatingKeys = history.map((h) => h.ratingKey);
    await fetchMissingDurations(statsRatingKeys);

    // ── 3. Aggregate data ─────────────────────────────────────────────────────
    const agg = aggregateStats(history, {
      days: STATS_DAYS,
      getDuration: getItemDuration,
      getUser: resolveAccountName,
      getPlatform: (r) => {
        const deviceObj = state.devicesMap[r.deviceID];
        return deviceObj
          ? deviceObj.platform || 'Unknown'
          : normalizePlatform(r.platform, r.player, r.device);
      },
    });
    const { topTitles, hourBuckets } = agg;

    // ── 4. Populate KPIs ──────────────────────────────────────────────────────
    document.getElementById('statsKpiPlays').textContent = agg.totalPlays.toLocaleString();
    document.getElementById('statsKpiWatchTime').textContent = formatStatsDuration(
      agg.totalDurationSec,
    );
    document.getElementById('statsKpiUsers').textContent = agg.uniqueUsers;
    document.getElementById('statsKpiTitles').textContent = agg.uniqueTitles.toLocaleString();
    document.getElementById('statsKpiAvgDaily').textContent = agg.avgDaily;

    // ── 5. Store aggregated data and render charts ────────────────────────────
    state.statsAggregated = agg;
    renderStatsCharts();

    // ── 6. Render Most-Played Titles list ─────────────────────────────────────
    const tl = document.getElementById('statsTitlesList');
    if (topTitles.length === 0) {
      tl.innerHTML = `<div class="empty-state"><span>No data</span></div>`;
    } else {
      const maxTitlePlays = topTitles[0].plays;
      tl.innerHTML = topTitles
        .map((t, i) => {
          const pct = maxTitlePlays > 0 ? Math.round((t.plays / maxTitlePlays) * 100) : 0;
          const icon = getContentIcon(t.type, 16, true);
          return `
          <div class="stats-title-row">
            <span class="stats-title-rank">${i + 1}</span>
            <span class="stats-title-name" title="${escapeHtml(t.title)}">${escapeHtml(t.title)}</span>
            <span class="stats-title-type">${icon}</span>
            <div class="stats-title-bar-wrap"><div class="stats-title-bar" style="width:${pct}%"></div></div>
            <span class="stats-title-plays">${t.plays}×</span>
          </div>
        `;
        })
        .join('');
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
