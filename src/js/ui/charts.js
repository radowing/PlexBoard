// ── CHARTS MODULE ─────────────────────────────────────────────────────────────
// The two charts of the Stats tab: activity over time (Chart.js) and the
// weekday-by-hour heatmap. Lists and headline numbers are in stats.js.
//
// Colours come from CSS custom properties at render time, so that switching the
// theme only takes drawing the charts again.

import { state } from '../state.js';
import { Chart } from '../chartSetup.js';
import { PLAY_TYPES } from '../statsAggregate.js';
import { formatStatsDuration } from '../utils.js';
import { html, renderInto, styleMap } from './lit.js';
import { setTip, tip } from './tooltip.js';

const CHART_FONT_FAMILY =
  "'Geist Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

const TYPE_LABELS = { episode: 'TV', movie: 'Movies', track: 'Music', other: 'Other' };

/** What the activity chart counts: 'plays' or 'time'. */
let measure = 'plays';

/** Read a CSS custom property, e.g. '--accent', for use on a canvas. */
const cssVar = (prop) => getComputedStyle(document.body).getPropertyValue(prop).trim();

/** '12%', and '0.4%' for the small ones. */
const percent = (share) => `${(share * 100).toFixed(share < 0.1 ? 1 : 0)}%`;

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

/** Draw both charts from `state.statsAggregated`: new data, or a new theme. */
export function renderStatsCharts() {
  if (!state.statsAggregated) return;
  renderActivity(state.statsAggregated);
  renderHeatmap(state.statsAggregated.weekHours);
}

/**
 * Switch the activity chart between plays and watch time.
 * @param {'plays'|'time'} next
 */
export function setActivityMeasure(next) {
  measure = next;
  document.querySelectorAll('[data-stats-measure]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(btn.dataset.statsMeasure === next));
  });
  if (state.statsAggregated) renderActivity(state.statsAggregated);
}

// ── Activity ──────────────────────────────────────────────────────────────────

/** Plays or hours per day, week or month, stacked by type. */
function renderActivity({ buckets, bucketUnit, byType }) {
  const inPlays = measure === 'plays';
  const types = PLAY_TYPES.filter((type) => byType[type].plays > 0);

  document.getElementById('statsActivityUnit').textContent =
    `${inPlays ? 'plays' : 'hours'} per ${bucketUnit}`;
  renderInto(
    types.map((type) => {
      const { plays, durationSec } = byType[type];
      return html`<li>
        <span class="legend-swatch" style=${styleMap({ background: `var(--type-${type})` })}></span>
        ${TYPE_LABELS[type]}
        <strong>${inPlays ? plays.toLocaleString() : formatStatsDuration(durationSec)}</strong>
      </li>`;
    }),
    document.getElementById('statsActivityLegend'),
  );

  const series = types.map((type) =>
    inPlays
      ? byType[type].bucketPlays
      : byType[type].bucketSeconds.map((sec) => Math.round(sec / 360) / 10),
  );
  /** Only the top segment of a bar has rounded corners; the others end in a gap. */
  const isTop = ({ datasetIndex, dataIndex }) =>
    series.slice(datasetIndex + 1).every((data) => data[dataIndex] === 0);

  const ticks = { color: cssVar('--text-muted'), font: { family: CHART_FONT_FAMILY, size: 10 } };

  const canvas = document.getElementById('statsActivityChart');
  setTip(canvas, activityTip);
  state.statsChartInstance?.destroy();
  state.statsChartInstance = new Chart(canvas, {
    type: 'bar',
    plugins: [hoverBand],
    data: {
      labels: buckets.map((b) => b.label),
      datasets: types.map((type, i) => ({
        label: TYPE_LABELS[type],
        data: series[i],
        backgroundColor: cssVar(`--type-${type}`),
        hoverBackgroundColor: cssVar(`--type-${type}`), // hoverBand marks the slot
        borderColor: cssVar('--bg-surface'),
        hoverBorderColor: cssVar('--bg-surface'),
        borderWidth: (ctx) => ({ top: isTop(ctx) ? 0 : 1 }),
        borderRadius: (ctx) => (isTop(ctx) ? { topLeft: 3, topRight: 3 } : 0),
        borderSkipped: 'bottom',
        maxBarThickness: 22,
        categoryPercentage: 0.86,
        barPercentage: 0.9,
      })),
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: { enabled: false }, // see activityTip()
      },
      scales: {
        x: {
          stacked: true,
          grid: { display: false },
          border: { display: false },
          ticks: { ...ticks, maxRotation: 0, autoSkip: true, autoSkipPadding: 18 },
        },
        y: {
          stacked: true,
          beginAtZero: true,
          border: { display: false },
          grid: { color: cssVar('--divider') },
          ticks: { ...ticks, maxTicksLimit: 5, ...(inPlays && { precision: 0 }) },
        },
      },
    },
  });
}

/** Shades the slot under the pointer, so the tooltip clearly belongs to it. */
const hoverBand = {
  id: 'hoverBand',
  beforeDatasetsDraw(chart) {
    const [active] = chart.getActiveElements();
    if (!active) return;
    const { ctx, chartArea, scales } = chart;
    const width = chartArea.width / chart.data.labels.length;
    ctx.save();
    ctx.fillStyle = cssVar('--border');
    ctx.fillRect(
      scales.x.getPixelForValue(active.index) - width / 2,
      chartArea.top,
      width,
      chartArea.height,
    );
    ctx.restore();
  },
};

/** What a day, week or month adds up to, for the slot under the pointer. */
function activityTip(event) {
  const chart = state.statsChartInstance;
  const [slot] = chart.getElementsAtEventForMode(event, 'index', { intersect: false }, false);
  if (!slot) return null;
  const { buckets, byType } = state.statsAggregated;
  const { index } = slot;
  const inPlays = measure === 'plays';
  const amountOf = (type) => byType[type][inPlays ? 'bucketPlays' : 'bucketSeconds'][index];
  const sum = (key) => PLAY_TYPES.reduce((total, type) => total + byType[type][key][index], 0);
  const plays = sum('bucketPlays');
  const time = formatStatsDuration(sum('bucketSeconds'));
  const total = inPlays ? plays : sum('bucketSeconds');

  return {
    title: buckets[index].title,
    value: inPlays ? plural(plays, 'play') : time,
    detail: plays === 0 ? '' : inPlays ? time : plural(plays, 'play'),
    rows: PLAY_TYPES.filter((type) => amountOf(type) > 0).map((type) => ({
      color: `var(--type-${type})`,
      label: TYPE_LABELS[type],
      value: inPlays ? amountOf(type).toLocaleString() : formatStatsDuration(amountOf(type)),
      share: amountOf(type) / total,
    })),
  };
}

// ── Heatmap ───────────────────────────────────────────────────────────────────

/** 0-23 as '12am' to '11pm'. */
const hourLabel = (h) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;

/** Weekday name; 0 is Sunday. 7 January 2024 was one. */
const dayName = (day, style) =>
  new Date(2024, 0, 7 + day).toLocaleDateString(undefined, { weekday: style });

/** The first day of the week where the reader lives (0 is Sunday); Monday if unknown. */
function firstWeekday() {
  try {
    const locale = new Intl.Locale(navigator.language);
    return (locale.getWeekInfo?.() ?? locale.weekInfo).firstDay % 7;
  } catch (_) {
    return 1;
  }
}

/**
 * When people watch: a row per weekday, a column per hour.
 * @param {number[][]} weekHours - Plays by weekday (Sunday first) and hour.
 */
function renderHeatmap(weekHours) {
  const max = Math.max(...weekHours.flat());
  const first = firstWeekday();
  const slot = (day, hour) =>
    `${dayName(day, 'long')} ${hourLabel(hour)}-${hourLabel((hour + 1) % 24)}`;

  let summary = 'plays by weekday and hour';
  if (max > 0) {
    const day = weekHours.findIndex((hours) => hours.includes(max));
    summary = `busiest: ${slot(day, weekHours[day].indexOf(max))}`;
  }
  document.getElementById('statsHeatmapReadout').textContent = summary;

  const grid = document.getElementById('statsHeatmap');
  grid.setAttribute('aria-label', `Plays by weekday and hour, ${summary}`);
  const total = weekHours.flat().reduce((sum, plays) => sum + plays, 0);
  const cellTip = (day, hour) => {
    const plays = weekHours[day][hour];
    const rows = [];
    if (plays > 0) {
      const ofDay = weekHours[day].reduce((sum, n) => sum + n, 0);
      rows.push(
        {
          label: `Of ${dayName(day, 'long')}`,
          value: percent(plays / ofDay),
          share: plays / ofDay,
        },
        { label: 'Of the whole week', value: percent(plays / total), share: plays / total },
      );
    }
    return {
      title: slot(day, hour),
      value: plural(plays, 'play'),
      rows,
      note: plays > 0 && plays === max ? 'The busiest hour of the week' : '',
    };
  };

  const rows = Array.from({ length: 7 }, (_, i) => (first + i) % 7).map(
    (day) => html`
      <span class="heatmap-day">${dayName(day, 'short')}</span>
      ${weekHours[day].map((plays, hour) => {
        // An empty hour keeps a faint cell; any play is clearly above it.
        const alpha = plays === 0 ? 0 : 0.18 + 0.82 * (plays / max);
        return html`<span
          class="heatmap-cell"
          style=${styleMap(plays ? { background: `rgba(var(--accent-rgb), ${alpha.toFixed(2)})` } : {})}
          ${tip(() => cellTip(day, hour))}
        ></span>`;
      })}
    `,
  );
  const hours = [0, 3, 6, 9, 12, 15, 18, 21].map(
    (h) => html`<span class="heatmap-hour">${hourLabel(h)}</span>`,
  );
  renderInto(html`${rows}<span></span>${hours}`, grid);
}
