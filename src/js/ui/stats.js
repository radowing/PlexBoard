// ── STATS TAB MODULE ──────────────────────────────────────────────────────────
// Fetches and aggregates watch-history data for the Stats tab.
// Chart rendering lives in ./charts.js so this file stays focused on data.

import { state, STATS_DAYS } from '../state.js';
import {
  fetchDevices,
  ensureAccountsMapLoaded,
  resolveAccountName,
  fetchMissingDurations,
  getItemDuration,
} from '../api.js';
import { formatStatsDuration, normalizePlatform } from '../utils.js';
import { aggregateStats } from '../statsAggregate.js';
import { serverGet } from '../http.js';
import { renderStatsCharts, rebuildStatsCharts, renderStatsHeatmap } from './charts.js';
import { getContentIcon } from './icons.js';
import { setVisible } from './core.js';
import { html, renderInto, styleMap, trusted } from './lit.js';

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
  setVisible(overlay, true);
  setVisible(errBanner, false);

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
      const data = await serverGet('/status/sessions/history/all', {
        sort: 'viewedAt:desc',
        'X-Plex-Container-Start': start,
        'X-Plex-Container-Size': pageSize,
      });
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
    renderInto(titlesTemplate(topTitles), tl);

    renderStatsHeatmap(hourBuckets);

    state.statsLoaded = true;
    setVisible(overlay, false);
  } catch (err) {
    console.error('fetchStatsTab failed:', err);
    setVisible(overlay, false);
    setVisible(errBanner, true);
  }
}

/** The Most Played Titles list. */
function titlesTemplate(topTitles) {
  if (topTitles.length === 0) return html`<div class="empty-state"><span>No data</span></div>`;
  const maxPlays = topTitles[0].plays;
  return topTitles.map((t, i) => {
    const pct = maxPlays > 0 ? Math.round((t.plays / maxPlays) * 100) : 0;
    return html`
      <div class="stats-title-row">
        <span class="stats-title-rank">${i + 1}</span>
        <span class="stats-title-name" title=${t.title}>${t.title}</span>
        <span class="stats-title-type">${trusted(getContentIcon(t.type, 16, true))}</span>
        <div class="stats-title-bar-wrap">
          <div class="stats-title-bar" style=${styleMap({ width: `${pct}%` })}></div>
        </div>
        <span class="stats-title-plays">${t.plays}×</span>
      </div>
    `;
  });
}
