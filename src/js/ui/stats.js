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
  getItemDuration
} from '../api.js';
import { formatStatsDuration, normalizePlatform, escapeHtml, localDateKey } from '../utils.js';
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

  const overlay   = document.getElementById('statsLoadingOverlay');
  const errBanner = document.getElementById('statsErrorBanner');
  overlay.style.display   = 'flex';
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
        { headers: getPlexHeaders() }
      );
      if (!res.ok) throw new Error('API_ERROR');

      const data = await res.json();
      const mc   = data.MediaContainer;
      totalSize  = parseInt(mc.totalSize || mc.size || 0, 10);
      const records = mc.Metadata || [];
      if (records.length === 0) break;

      allHistory = allHistory.concat(records);

      // Stop early if we've reached entries older than the cutoff.
      const oldest = records[records.length - 1];
      if (oldest.viewedAt && oldest.viewedAt < cutoffSec) break;

      start += pageSize;
    }

    const history = allHistory.filter(r => r.viewedAt && r.viewedAt >= cutoffSec);

    // ── 2. Resolve missing durations ─────────────────────────────────────────
    const statsRatingKeys = history.map(h => h.ratingKey);
    await fetchMissingDurations(statsRatingKeys);

    // ── 3. Aggregate data ─────────────────────────────────────────────────────
    const totalPlays = history.length;
    let totalDurationSec = 0;

    const userPlays    = {}; // { username: { plays, durationSec } }
    const titlePlays   = {}; // { titleKey: { title, type, plays } }
    const contentType  = { movie: 0, episode: 0, track: 0, other: 0 };
    const playMethod   = { direct: 0, stream: 0, transcode: 0 };
    const dayBuckets   = {}; // { 'YYYY-MM-DD': count }
    const dayDuration  = {}; // { 'YYYY-MM-DD': totalSec }
    const hourBuckets  = new Array(24).fill(0);
    const platformCounts = {}; // { platform: count }
    const uniqueTitles = new Set();

    // Pre-populate day buckets in ascending order.
    const dayLabels = [];
    for (let i = STATS_DAYS - 1; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const key = localDateKey(d); // local day, to match the local-date labels
      dayLabels.push(d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
      dayBuckets[key] = 0;
    }

    for (const r of history) {
      const durSec = getItemDuration(r);
      totalDurationSec += durSec;

      // ── User aggregation ──
      const user = resolveAccountName(r);
      if (!userPlays[user]) userPlays[user] = { plays: 0, durationSec: 0 };
      userPlays[user].plays++;
      userPlays[user].durationSec += durSec;

      // ── Title aggregation (group episodes by show) ──
      let titleKey     = r.ratingKey || r.title || 'unknown';
      let displayTitle = r.title || 'Unknown';
      if (r.type === 'episode') {
        displayTitle = r.grandparentTitle || displayTitle;
        titleKey     = r.grandparentRatingKey || r.grandparentTitle || titleKey;
      }
      if (!titlePlays[titleKey]) titlePlays[titleKey] = { title: displayTitle, type: r.type || 'other', plays: 0 };
      titlePlays[titleKey].plays++;
      uniqueTitles.add(titleKey);

      // ── Content type ──
      if      (r.type === 'movie')   contentType.movie++;
      else if (r.type === 'episode') contentType.episode++;
      else if (r.type === 'track')   contentType.track++;
      else                           contentType.other++;

      // ── Play method ──
      const td = (r.transcodeDecision || '').toLowerCase();
      if      (td === 'transcode')                    playMethod.transcode++;
      else if (td === 'copy' || td === 'directstream') playMethod.stream++;
      else                                             playMethod.direct++;

      // ── Platform ──
      const deviceObj = state.devicesMap[r.deviceID];
      const plat = deviceObj
        ? (deviceObj.platform || 'Unknown')
        : normalizePlatform(r.platform, r.player, r.device);
      platformCounts[plat] = (platformCounts[plat] || 0) + 1;

      // ── Time buckets ──
      if (r.viewedAt) {
        const dateKey = localDateKey(new Date(r.viewedAt * 1000));
        if (dayBuckets[dateKey] !== undefined) {
          dayBuckets[dateKey]++;
          dayDuration[dateKey] = (dayDuration[dateKey] || 0) + durSec;
        }
        hourBuckets[new Date(r.viewedAt * 1000).getHours()]++;
      }
    }

    // Build arrays in the same order as dayLabels.
    const dayCounts = [];
    const avgDurationPerDay = [];
    for (const key of Object.keys(dayBuckets)) {
      dayCounts.push(dayBuckets[key]);
      avgDurationPerDay.push(parseFloat(((dayDuration[key] || 0) / 3600).toFixed(1)));
    }

    const topUsers     = Object.entries(userPlays).sort((a, b) => b[1].plays - a[1].plays).slice(0, 7);
    const topTitles    = Object.values(titlePlays).sort((a, b) => b.plays - a.plays).slice(0, 10);
    const topPlatforms = Object.entries(platformCounts).sort((a, b) => b[1] - a[1]).slice(0, 6);
    const avgDaily     = STATS_DAYS > 0 ? (totalPlays / STATS_DAYS).toFixed(1) : '0';

    // ── 4. Populate KPIs ──────────────────────────────────────────────────────
    document.getElementById('statsKpiPlays').textContent     = totalPlays.toLocaleString();
    document.getElementById('statsKpiWatchTime').textContent = formatStatsDuration(totalDurationSec);
    document.getElementById('statsKpiUsers').textContent     = Object.keys(userPlays).length;
    document.getElementById('statsKpiTitles').textContent    = uniqueTitles.size.toLocaleString();
    document.getElementById('statsKpiAvgDaily').textContent  = avgDaily;

    // ── 5. Store aggregated data and render charts ────────────────────────────
    state.statsAggregated = {
      dayLabels, dayCounts, topUsers, totalPlays,
      contentType, playMethod,
      avgDurationPerDay, hourBuckets, topTitles, topPlatforms
    };
    renderStatsCharts();

    // ── 6. Render Most-Played Titles list ─────────────────────────────────────
    const tl = document.getElementById('statsTitlesList');
    if (topTitles.length === 0) {
      tl.innerHTML = `<div class="empty-state"><span>No data</span></div>`;
    } else {
      const maxTitlePlays = topTitles[0].plays;
      tl.innerHTML = topTitles.map((t, i) => {
        const pct  = maxTitlePlays > 0 ? Math.round((t.plays / maxTitlePlays) * 100) : 0;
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
      }).join('');
    }

    renderStatsHeatmap(hourBuckets);

    state.statsLoaded = true;
    overlay.style.display = 'none';

  } catch (err) {
    console.error('fetchStatsTab failed:', err);
    overlay.style.display   = 'none';
    errBanner.style.display = 'block';
  }
}

