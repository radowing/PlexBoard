// ── STATS TAB MODULE ──────────────────────────────────────────────────────────
// Fetches and aggregates watch-history data for the Stats tab.
// Chart rendering lives in ./charts.js so this file stays focused on data.

import { state } from '../state.js';
import {
  fetchDevices,
  ensureAccountsMapLoaded,
  fetchDurations,
  getServerMachineId,
} from '../api.js';
import { formatStatsDuration } from '../utils.js';
import { serverGet } from '../http.js';
import * as historyStore from '../historyStore.js';
import { loadHistoryWindow } from '../statsHistory.js';
import { computeStats } from '../statsCompute.js';
import {
  STATS_RANGES,
  DEFAULT_STATS_RANGE,
  isStatsRange,
  rangeStartSec,
  rangeDays,
} from '../statsRanges.js';
import { renderStatsCharts, rebuildStatsCharts, renderStatsHeatmap } from './charts.js';
import { getContentIcon } from './icons.js';
import { setVisible } from './core.js';
import { html, renderInto, styleMap, trusted } from './lit.js';

// Re-export so callers that imported rebuildStatsCharts from this file don't break.
export { rebuildStatsCharts };

const RANGE_KEY = 'plexboardStatsRange';

/** The load in progress, or null. A newer one takes its place and cancels it. */
let currentLoad = null;

/** The range of the numbers on screen, or null while there are none. */
let shownRange = null;

/** The range picked last time. The demo always starts on the default. */
function savedRange() {
  const saved = state.demo ? null : localStorage.getItem(RANGE_KEY);
  return isStatsRange(saved) ? saved : DEFAULT_STATS_RANGE;
}

/** Mark the picked range in the range picker. */
function setRange(range) {
  state.statsRange = range;
  document.querySelectorAll('[data-stats-range]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.statsRange === range));
  });
}

/**
 * Show the stats for another time range.
 * @param {string} range - A key of STATS_RANGES.
 */
export function changeStatsRange(range) {
  if (!isStatsRange(range) || range === state.statsRange) return;
  setRange(range);
  state.statsLoaded = false;
  return fetchStatsTab(false);
}

/** Show or hide the signs that new numbers are on their way. */
function setLoading(loading) {
  // The first load has nothing to dim: it shows the large spinner instead.
  setVisible(document.getElementById('statsLoadingOverlay'), loading && !shownRange);
  setVisible(document.getElementById('statsRangeSpinner'), loading && Boolean(shownRange));
  const content = document.getElementById('statsContent');
  content.classList.toggle('is-stale', loading && Boolean(shownRange));
  content.setAttribute('aria-busy', String(loading));
}

/**
 * Fetch and aggregate the watch history of the picked range, then populate all
 * KPI indicators and kick off chart rendering.
 *
 * @param {boolean} [force=false] - Reload even if the tab already has data, and
 *   download the whole window again instead of only new plays.
 */
export async function fetchStatsTab(force = false) {
  if (state.connectionStatus !== 'connected') return;
  if (!force && state.statsLoaded) return;

  setRange(state.statsRange ?? savedRange());
  const range = state.statsRange;
  if (!force && currentLoad?.range === range) return;

  const load = { range };
  currentLoad = load;
  const isCancelled = () => currentLoad !== load;

  setLoading(true);
  setVisible(document.getElementById('statsErrorBanner'), false);

  try {
    const agg = await loadStats(range, force, isCancelled);
    if (isCancelled()) return;

    state.statsAggregated = agg;
    shownRange = range;
    renderStats(agg, range);
    state.statsLoaded = true;
    if (!state.demo) localStorage.setItem(RANGE_KEY, range);
  } catch (err) {
    if (isCancelled()) return;
    console.error('fetchStatsTab failed:', err);
    // The old numbers stay on screen, so the picker must name their range.
    if (shownRange) setRange(shownRange);
    setVisible(document.getElementById('statsErrorBanner'), true);
  } finally {
    if (!isCancelled()) {
      currentLoad = null;
      setLoading(false);
    }
  }
}

/**
 * Bring the history of a range up to date and work out its numbers.
 * @param {string} range
 * @param {boolean} force
 * @param {() => boolean} isCancelled - True once another load took over: the
 *   result is not used, so stop asking the server for more.
 */
async function loadStats(range, force, isCancelled) {
  const now = new Date();
  await Promise.all([fetchDevices(), ensureAccountsMapLoaded()]);

  // ── 1. Plays in the window: stored ones plus whatever is new ───────────────
  const { rows: history, downloaded } = await loadHistoryWindow({
    serverKey: await getServerMachineId(),
    cutoffSec: rangeStartSec(range, now),
    force,
    // The demo's history is made up on every visit: don't keep it.
    store: state.demo ? null : historyStore,
    fetchPage: async (start, size) => {
      if (isCancelled()) throw new Error('Another range was picked');
      const data = await serverGet('/status/sessions/history/all', {
        sort: 'viewedAt:desc',
        'X-Plex-Container-Start': start,
        'X-Plex-Container-Size': size,
      });
      const mc = data.MediaContainer;
      return {
        records: mc.Metadata || [],
        total: parseInt(mc.totalSize || mc.size || 0, 10),
      };
    },
  });
  console.log(`[PlexBoard] Stats: ${history.length} plays, ${downloaded} downloaded.`);

  // ── 2. Resolve missing durations ───────────────────────────────────────────
  await fetchDurations(
    history.map((h) => h.ratingKey),
    isCancelled,
  );

  // ── 3. Aggregate (in a Web Worker) ──────────────────────────────────────────
  return computeStats(history, {
    days: rangeDays(range, history, now),
    now: now.getTime(),
    durationCache: state.durationCache,
    accountsMap: state.accountsMap,
    ownerName: state.statsAdminUsername,
    devicesMap: state.devicesMap,
  });
}

/** Put the numbers on the page. */
function renderStats(agg, range) {
  const setText = (id, text) => (document.getElementById(id).textContent = text);

  setText('statsRangeLabel', `- ${STATS_RANGES[range].description}`);
  setText('statsKpiPlays', agg.totalPlays.toLocaleString());
  setText('statsKpiWatchTime', formatStatsDuration(agg.totalDurationSec));
  setText('statsKpiUsers', agg.uniqueUsers);
  setText('statsKpiTitles', agg.uniqueTitles.toLocaleString());
  setText('statsKpiAvgDaily', agg.avgDaily);
  setText('statsPlaysUnit', `per ${agg.bucketUnit}`);
  setText('statsWatchTimeUnit', `hours per ${agg.bucketUnit}`);

  renderStatsCharts();
  renderStatsHeatmap(agg.hourBuckets);
  renderInto(titlesTemplate(agg.topTitles), document.getElementById('statsTitlesList'));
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
