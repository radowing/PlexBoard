// ── BANDWIDTH (OVERVIEW) ──────────────────────────────────────────────────────
// What all streams use together: LAN and WAN stacked, so that the top edge is
// the total. The chart gets one point per poll (see timers.js), and the large
// number is always its last point.

import { Chart } from '../shared/chartSetup.js';
import { formatBandwidth } from '../../plex/sessionInfo.js';
import { state } from '../../state.js';
import { refreshTooltip, setTip } from '../shared/tooltip.js';

const CHART_FONT = "'Geist Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

/** Read a CSS custom property, e.g. '--accent', for use on a canvas. */
const cssVar = (prop) => getComputedStyle(document.body).getPropertyValue(prop).trim();

/** The time of a sample: 24-hour, with seconds. */
function timeLabel(date) {
  return date.toLocaleTimeString(undefined, {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

const toMbps = (kbps) => parseFloat((kbps / 1000).toFixed(2));

/** '21.6 Mbps', from the chart's own numbers. */
const formatMbps = (mbps) => formatBandwidth(mbps * 1000) || '0 Mbps';

/**
 * Fill the chart with earlier samples, oldest first, so it doesn't start empty.
 * Used by the demo, which can say what its streams used before.
 * @param {{ time: number, lanKbps: number, wanKbps: number }[]} samples
 */
export function seedBandwidthHistory(samples) {
  const { labels, lan, wan } = state.bandwidthData;
  samples.slice(-labels.length).forEach((s, n, { length }) => {
    const i = labels.length - length + n;
    labels[i] = timeLabel(new Date(s.time));
    lan[i] = toMbps(s.lanKbps);
    wan[i] = toMbps(s.wanKbps);
  });
}

/** Forget the samples: the next sign-in may be to another server. */
export function resetBandwidth() {
  const { labels, lan, wan } = state.bandwidthData;
  labels.fill('');
  lan.fill(null);
  wan.fill(null);
  state.bandwidthChartInstance?.update('none');
  for (const id of ['bandwidthNow', 'bandwidthLan', 'bandwidthWan']) {
    document.getElementById(id).textContent = '-';
  }
}

/**
 * Add one point to the chart, and show it as the current value.
 * @param {number} lanKbps
 * @param {number} wanKbps
 */
export function addBandwidthPoint(lanKbps, wanKbps) {
  const { labels, lan, wan } = state.bandwidthData;
  // Now is always the right edge; what came before moves to the left.
  for (const [list, value] of [
    [labels, timeLabel(new Date())],
    [lan, toMbps(lanKbps)],
    [wan, toMbps(wanKbps)],
  ]) {
    list.push(value);
    list.shift();
  }

  const show = (id, kbps) =>
    (document.getElementById(id).textContent = formatBandwidth(kbps) || '0 Mbps');
  show('bandwidthNow', lanKbps + wanKbps);
  show('bandwidthLan', lanKbps);
  show('bandwidthWan', wanKbps);

  if (state.activeTab !== 'overview') return;
  if (state.bandwidthChartInstance) state.bandwidthChartInstance.update('none');
  else initBandwidthChart();
  // The chart moved under a pointer that didn't.
  refreshTooltip(document.getElementById('bandwidthChart'));
}

/** Draw the chart, again when it exists: a new theme has other colours. */
export function initBandwidthChart() {
  const canvas = document.getElementById('bandwidthChart');
  const { labels, lan, wan } = state.bandwidthData;
  const ticks = { color: cssVar('--text-muted'), font: { family: CHART_FONT, size: 10 } };
  const area = (label, data, color, fill) => ({
    label,
    data,
    fill,
    borderColor: color,
    backgroundColor: `${color}47`,
    pointHoverBackgroundColor: color,
    borderWidth: 2,
    cubicInterpolationMode: 'monotone', // never dips below zero, unlike tension
    pointRadius: 0,
    pointHoverRadius: 4,
  });

  setTip(canvas, bandwidthTip);
  state.bandwidthChartInstance?.destroy();
  state.bandwidthChartInstance = new Chart(canvas, {
    type: 'line',
    plugins: [hoverLine],
    data: {
      labels,
      datasets: [
        area('LAN', lan, cssVar('--net-lan'), 'origin'),
        area('WAN', wan, cssVar('--net-wan'), '-1'),
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: { enabled: false }, // see bandwidthTip()
      },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: { ...ticks, maxRotation: 0, autoSkip: true, autoSkipPadding: 40 },
        },
        y: {
          stacked: true,
          beginAtZero: true,
          suggestedMax: 1,
          border: { display: false },
          grid: { color: cssVar('--divider') },
          ticks: { ...ticks, maxTicksLimit: 5 },
        },
      },
    },
  });
}

/** A line through the moment under the pointer. */
const hoverLine = {
  id: 'hoverLine',
  beforeDatasetsDraw(chart) {
    const [active] = chart.getActiveElements();
    if (!active) return;
    const { ctx, chartArea } = chart;
    ctx.save();
    ctx.strokeStyle = cssVar('--border-focus');
    ctx.beginPath();
    ctx.moveTo(active.element.x, chartArea.top);
    ctx.lineTo(active.element.x, chartArea.bottom);
    ctx.stroke();
    ctx.restore();
  },
};

/** What the streams used at the moment under the pointer. */
function bandwidthTip({ clientX }) {
  const chart = state.bandwidthChartInstance;
  const { left } = chart.canvas.getBoundingClientRect();
  const index = chart.scales.x.getValueForPixel(clientX - left);
  const { labels, lan, wan } = state.bandwidthData;
  if ((lan[index] ?? null) === null) return null;
  const total = lan[index] + wan[index];
  const row = (label, color, mbps) => ({
    color: `var(${color})`,
    label,
    value: formatMbps(mbps),
    share: total > 0 ? mbps / total : 0,
  });
  return {
    title: labels[index],
    value: formatMbps(total),
    // In the order they are stacked.
    rows: [row('WAN', '--net-wan', wan[index]), row('LAN', '--net-lan', lan[index])],
  };
}
