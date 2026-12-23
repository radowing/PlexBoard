// ── STATS TAB MODULE ──────────────────────────────────────────────────────────
// Fetches and aggregates watch-history data for the Stats tab.
// Renders the headline numbers and the ranked lists; the charts are in ./charts.js.

import { state } from '../state.js';
import { emit } from '../events.js';
import {
  fetchDevices,
  ensureAccountsMapLoaded,
  ensureCurrentAccountIdsLoaded,
  fetchDurations,
  getTypicalLengths,
} from '../api.js';
import { formatStatsDuration } from '../utils.js';
import { fetchPlaysPage, loadPlays } from '../plays.js';
import { computeStats } from '../statsCompute.js';
import {
  STATS_RANGES,
  DEFAULT_STATS_RANGE,
  isStatsRange,
  previousPeriod,
  rangeStartSec,
  rangeDays,
} from '../statsRanges.js';
import { renderStatsCharts } from './charts.js';
import { getPlatformIcon } from './icons.js';
import { userAvatar } from './avatar.js';
import { setVisible } from './core.js';
import { rememberPosters } from './savedPosters.js';
import { setTip, tip } from './tooltip.js';
import { html, renderInto, styleMap, trusted } from './lit.js';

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

/** Explain the headline numbers. Called once, at startup. */
export function initStatsTips() {
  setTip(document.getElementById('statsKpiWatchTime').closest('.stats-kpi-card'), () => {
    const totals = state.statsAggregated?.totals;
    if (!totals?.plays) return null;
    const rows = [
      { label: 'Per user', value: formatStatsDuration(totals.durationSec / totals.users) },
      { label: 'Per play', value: formatStatsDuration(totals.durationSec / totals.plays) },
    ];
    if (totals.estimatedSec > 0) {
      rows.push({
        label: 'Estimated, for deleted titles',
        value: formatStatsDuration(totals.estimatedSec),
      });
    }
    return {
      title: 'Watch time, all users together',
      rows,
      note: 'Every play counts with the full length of its title: Plex does not say how much of it was watched.',
    };
  });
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

/** Forget the numbers: the next sign-in may be to another server. */
export function resetStats() {
  currentLoad = null;
  shownRange = null;
  state.statsLoaded = false;
  state.statsAggregated = null;
  setLoading(false);
}

/** Show or hide the signs that new numbers are on their way. */
function setLoading(loading) {
  // The first load has nothing to dim: it shows the large spinner instead.
  setVisible(document.getElementById('statsLoadingOverlay'), loading && !shownRange);
  setVisible(document.getElementById('statsRangeSpinner'), loading && Boolean(shownRange));
  const content = document.getElementById('statsContent');
  setVisible(content, Boolean(shownRange));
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
    setLoading(true); // the charts measure their cards: show those first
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
  const startSec = rangeStartSec(range, now);
  const before = previousPeriod(range, now);
  ensureCurrentAccountIdsLoaded(); // brings profile pictures too; nothing waits for it
  await Promise.all([fetchDevices(), ensureAccountsMapLoaded()]);

  // ── 1. Plays of the range and of the period before it: stored ones plus new ──
  const { rows, downloaded, serverTotal } = await loadPlays(before ? before.fromSec : startSec, {
    force,
    isCancelled,
  });
  console.log(`[PlexBoard] Stats: ${rows.length} plays, ${downloaded} downloaded.`);

  const history = rows.filter((r) => r.viewedAt >= startSec);
  let previous = null;
  if (before && (await reachesBackTo(before.fromSec, serverTotal))) {
    previous = rows.filter((r) => r.viewedAt >= before.fromSec && r.viewedAt < before.toSec);
  }

  // ── 2. Resolve missing durations ───────────────────────────────────────────
  await fetchDurations([...history, ...(previous ?? [])], isCancelled);
  if (!isCancelled()) rememberPosters(history);

  // ── 3. Aggregate (in a Web Worker) ──────────────────────────────────────────
  return computeStats(history, {
    days: rangeDays(range, history, now),
    now: now.getTime(),
    previous,
    durationCache: state.durationCache,
    typical: getTypicalLengths(),
    accountsMap: state.accountsMap,
    ownerName: state.statsAdminUsername,
    devicesMap: state.devicesMap,
  });
}

/**
 * Whether the server's history goes back to a time. If it began later, the
 * period before is not complete, and comparing with it would show false growth.
 */
async function reachesBackTo(sec, serverTotal) {
  if (serverTotal === 0) return false;
  try {
    const { records } = await fetchPlaysPage(serverTotal - 1, 1);
    return records[0]?.viewedAt <= sec;
  } catch (err) {
    console.warn('Could not find the oldest play:', err);
    return false;
  }
}

/** '▲ 12%', or null when there was nothing before. */
function formatPercentChange(value, before) {
  if (!before) return null;
  const pct = Math.round(((value - before) / before) * 100);
  return pct === 0 ? 'Same' : `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct).toLocaleString()}%`;
}

/** '▲ 3': a percentage says little about a handful of users. */
function formatCountChange(value, before) {
  const diff = value - before;
  return diff === 0 ? 'Same' : `${diff > 0 ? '▲' : '▼'} ${Math.abs(diff).toLocaleString()}`;
}

/** Put the numbers on the page. */
function renderStats(agg, range) {
  const { totals, previousTotals } = agg;
  const setText = (id, text) => (document.getElementById(id).textContent = text);

  setText('statsRangeLabel', `- ${STATS_RANGES[range].description}`);
  setText('statsKpiPlays', totals.plays.toLocaleString());
  setText('statsKpiAvgDaily', `${agg.avgDaily} a day`);
  setText('statsKpiWatchTime', formatStatsDuration(totals.durationSec));
  const estimated = Math.round((totals.estimatedSec / totals.durationSec) * 100) || 0;
  setText('statsKpiEstimated', estimated > 0 ? `${estimated}% estimated` : '');
  setText('statsKpiUsers', totals.users.toLocaleString());
  setText('statsKpiTitles', totals.titles.toLocaleString());

  const before = STATS_RANGES[range].description.replace('last', 'prev.');
  for (const [id, key, format] of [
    ['statsDeltaPlays', 'plays', formatPercentChange],
    ['statsDeltaWatchTime', 'durationSec', formatPercentChange],
    ['statsDeltaUsers', 'users', formatCountChange],
    ['statsDeltaTitles', 'titles', formatCountChange],
  ]) {
    const change = previousTotals && format(totals[key], previousTotals[key]);
    const note = change
      ? html`<strong>${change}</strong> vs ${before}`
      : range === 'all'
        ? 'since the first play'
        : 'nothing earlier to compare';
    renderInto(html`${note}`, document.getElementById(id));
  }

  renderStatsCharts();
  renderRankings();
}

/** The ranked lists of the numbers on screen. Again when a picture turns up. */
export function renderRankings() {
  if (!shownRange || !state.statsAggregated) return;
  const agg = state.statsAggregated;
  const range = shownRange;
  const { totals } = agg;
  const { plays } = totals;
  const time = (entry) => formatStatsDuration(entry.durationSec);
  const share = (entry) => `${Math.round((entry.plays / plays) * 100)}%`;
  const rank = (_, i) => i + 1;
  renderRanking('statsUsers', withRest(agg.topUsers, totals, 'Everyone else'), {
    detail: time,
    lead: (entry) =>
      entry.isRest ? '' : userAvatar(entry.name, state.accountThumbs[accountIdOf(entry.name)]),
    filters: (entry) => {
      const user = accountIdOf(entry.name);
      return user && { user, range };
    },
  });
  renderRanking('statsPlatforms', withRest(agg.topPlatforms, totals, 'Other'), {
    detail: share,
    lead: (entry) => (entry.isRest ? '' : trusted(getPlatformIcon(entry.name))),
  });
  for (const [id, entries, type] of [
    ['statsShows', agg.topShows, 'episode'],
    ['statsMovies', agg.topMovies, 'movie'],
    ['statsArtists', agg.topArtists, 'track'],
  ]) {
    const filters = (entry) => ({ type, search: entry.name, range });
    renderRanking(id, entries, { detail: time, lead: rank, filters });
  }

  // Many servers have no music: leave the room to the other two.
  const hasMusic = agg.topArtists.length > 0;
  setVisible(document.getElementById('statsArtists').closest('.chart-card'), hasMusic);
  document.getElementById('statsContent').classList.toggle('no-music', !hasMusic);
}

/** The account behind a name in the lists, or undefined for an unknown one. */
function accountIdOf(name) {
  // Account 0 is another ID of the owner, account 1.
  return Object.keys(state.accountsMap).find((id) => id !== '0' && state.accountsMap[id] === name);
}

/**
 * When a list leaves plays out, make its last row stand for all the rest, so
 * the rows add up to the total and the list gets no longer.
 */
function withRest(entries, totals, name) {
  const sumOf = (list, key) => list.reduce((total, entry) => total + entry[key], 0);
  if (sumOf(entries, 'plays') >= totals.plays) return entries;
  const shown = entries.slice(0, -1);
  const plays = totals.plays - sumOf(shown, 'plays');
  const durationSec = totals.durationSec - sumOf(shown, 'durationSec');
  return [...shown, { name, plays, durationSec, isRest: true }];
}

/**
 * Fill a ranked list: name, a detail, plays, and a bar for comparing.
 * @param {string} id - The `<ol>` to fill.
 * @param {{ name: string, plays: number, durationSec: number, isRest?: boolean }[]} entries
 * @param {object} options
 * @param {(entry: object) => string} options.detail
 * @param {(entry: object, index: number) => any} options.lead - What stands before the name.
 * @param {(entry: object) => object|undefined} [options.filters] - The History
 *   filters that show an entry's plays; its row then opens them.
 */
function renderRanking(id, entries, { detail, lead, filters }) {
  const { totals } = state.statsAggregated;
  const max = Math.max(...entries.map((entry) => entry.plays));
  const nameOf = (entry) => {
    const target = !entry.isRest && filters?.(entry);
    if (!target) return entry.name;
    return html`<button
      type="button"
      class="rank-link"
      aria-label=${`${entry.name}: show in History`}
      @click=${() => emit('showHistory', target)}
    >
      ${entry.name}
    </button>`;
  };
  const rows = entries.map(
    (entry, i) => html`
      <li
        class="rank-row ${entry.isRest ? 'is-rest' : ''}"
        ${tip(() => ({
          title: entry.name,
          value: entry.plays.toLocaleString(),
          detail: entry.plays === 1 ? 'play' : 'plays',
          rows: [
            { label: 'Watch time', value: formatStatsDuration(entry.durationSec) },
            {
              label: 'Of all plays',
              value: `${Math.round((entry.plays / totals.plays) * 100)}%`,
              share: entry.plays / totals.plays,
            },
          ],
          note: !entry.isRest && filters?.(entry) ? 'Open in History' : '',
        }))}
      >
        <span class="rank-lead" aria-hidden="true">${lead(entry, i)}</span>
        <span class="rank-name">${nameOf(entry)}</span>
        <span class="rank-detail">${detail(entry)}</span>
        <span class="rank-value">${entry.plays.toLocaleString()}</span>
        <span class="rank-bar"
          ><span style=${styleMap({ width: `${(entry.plays / max) * 100}%` })}></span
        ></span>
      </li>
    `,
  );
  const empty = html`<li class="rank-empty">No plays in this period</li>`;
  renderInto(rows.length > 0 ? rows : empty, document.getElementById(id));
}
