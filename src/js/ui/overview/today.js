// ── TODAY (OVERVIEW) ──────────────────────────────────────────────────────────
// Today's plays, watch time and users, compared with yesterday until the same
// time of day. The plays come through the same store as Stats and History.

import { state } from '../../state.js';
import { ensureAccountsMapLoaded, fetchDurations, getTypicalLengths } from '../../plex/api.js';
import { loadPlays } from '../../data/plays.js';
import { PLAY_TYPES, TYPE_LABELS } from '../../data/statsAggregate.js';
import { computeStats } from '../../data/statsCompute.js';
import { todayAndYesterday } from '../../data/statsRanges.js';
import { formatStatsDuration } from '../../utils.js';
import { html, renderInto } from '../shared/lit.js';
import { rememberPosters } from '../shared/savedPosters.js';
import { setTip } from '../shared/tooltip.js';

/** The numbers on screen (see aggregateStats), or null. */
let shown = null;
/** The load in progress; a newer one takes its place. */
let currentLoad = null;

const el = (id) => document.getElementById(id);

export async function fetchToday() {
  if (state.connectionStatus !== 'connected') return;
  const load = (currentLoad = {});
  const isCancelled = () => currentLoad !== load;
  try {
    const now = new Date();
    const { startSec, yesterday } = todayAndYesterday(now);
    await ensureAccountsMapLoaded();
    const { rows } = await loadPlays(yesterday.fromSec, { isCancelled });
    const today = rows.filter((r) => r.viewedAt >= startSec);
    const before = rows.filter((r) => r.viewedAt < yesterday.toSec);
    await fetchDurations([...today, ...before], isCancelled);
    if (!isCancelled()) rememberPosters([...today, ...before]);
    const agg = await computeStats(today, {
      days: 1,
      now: now.getTime(),
      previous: before,
      durationCache: state.durationCache,
      typical: getTypicalLengths(),
      accountsMap: state.accountsMap,
      ownerName: state.statsAdminUsername,
      devicesMap: state.devicesMap,
    });
    if (isCancelled()) return;
    shown = agg;
    render(agg);
  } catch (err) {
    if (isCancelled()) return;
    console.error("Could not load today's plays:", err);
    // Yesterday's numbers would be wrong under "today", but these are minutes old.
    if (!shown) for (const { id } of CARDS) el(`${id}Delta`).textContent = 'not available';
  }
}

/** Forget the numbers: the next sign-in may be to another server. */
export function resetToday() {
  currentLoad = null;
  shown = null;
  for (const { id } of CARDS) {
    el(id).textContent = '-';
    renderInto(html`&nbsp;`, el(`${id}Delta`));
  }
}

const count = (n) => n.toLocaleString();

/** The three cards: how each number of `totals` is written and explained. */
const CARDS = [
  {
    id: 'todayPlays',
    key: 'plays',
    format: count,
    title: 'Plays today',
    rows: ({ byType, totals }) =>
      typeRows(byType, ({ plays }) => ({ value: count(plays), share: plays / totals.plays })),
  },
  {
    id: 'todayWatchTime',
    key: 'durationSec',
    format: formatStatsDuration,
    title: 'Watch time today, all users together',
    rows: ({ byType, totals }) =>
      typeRows(byType, ({ durationSec }) => ({
        value: formatStatsDuration(durationSec),
        share: durationSec / totals.durationSec,
      })),
    note: 'Every play counts with the full length of its title.',
  },
  {
    id: 'todayUsers',
    key: 'users',
    format: count,
    title: 'Who watched today, by plays',
    rows: ({ topUsers, totals }) =>
      topUsers.map(({ name, plays }) => ({
        label: name,
        value: count(plays),
        share: plays / totals.plays,
      })),
  },
];

const typeRows = (byType, amounts) =>
  PLAY_TYPES.filter((type) => byType[type].plays > 0).map((type) => ({
    color: `var(--type-${type})`,
    label: TYPE_LABELS[type],
    ...amounts(byType[type]),
  }));

function render({ totals, previousTotals }) {
  for (const { id, key, format } of CARDS) {
    const diff = totals[key] - previousTotals[key];
    // Seconds that make no difference in what is shown are none.
    const isSame = format(totals[key]) === format(previousTotals[key]);
    const change = isSame ? 'Same' : `${diff > 0 ? '▲' : '▼'} ${format(Math.abs(diff))}`;
    el(id).textContent = format(totals[key]);
    renderInto(html`<strong>${change}</strong> vs yesterday`, el(`${id}Delta`));
  }
}

/** Explain the numbers. Called once, at startup. */
export function initTodayTips() {
  for (const { id, key, format, title, rows, note } of CARDS) {
    setTip(el(id).closest('.stats-kpi-card'), () => {
      if (!shown) return null;
      return {
        title,
        value: format(shown.totals[key]),
        rows: [
          ...rows(shown),
          { label: 'Yesterday by this time', value: format(shown.previousTotals[key]) },
        ],
        note,
      };
    });
  }
}
