// ── CHARTS MODULE ─────────────────────────────────────────────────────────────
// Renders all Chart.js instances and the heatmap for the Stats tab.
// Extracted from stats.js so data-aggregation logic and chart-rendering logic
// live in separate, focused files.
//
// All color values are read from CSS custom properties at render time so that
// the light/dark theme toggle automatically applies to every chart.

import { state } from '../state.js';
import { Chart } from '../chartSetup.js';
import { getPlatformIcon, getContentIcon } from './icons.js';
import { html, renderInto, styleMap, trusted } from './lit.js';
import { setVisible } from './core.js';

// ── Shared helpers ────────────────────────────────────────────────────────────

/**
 * Read a CSS custom property value from the document body.
 * @param {string} prop - e.g. '--accent'
 * @returns {string} The trimmed value.
 */
function cssVar(prop) {
  return getComputedStyle(document.body).getPropertyValue(prop).trim();
}

/**
 * Font family string used across all Chart.js instances.
 * Kept as a constant so it is defined in one place.
 */
const CHART_FONT_FAMILY =
  "'Geist Variable', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

// ── Public API ────────────────────────────────────────────────────────────────

/**
 * Render (or re-render) all stats charts using `state.statsAggregated`.
 * Destroys any existing Chart.js instances before creating new ones so that
 * theme switches result in fully re-coloured charts.
 */
export function renderStatsCharts() {
  if (!state.statsAggregated) return;

  const { buckets, bucketCounts, bucketHours, contentType, totalPlays, topPlatforms } =
    state.statsAggregated;

  const isLight = document.body.classList.contains('light-theme');
  const gridColor = isLight ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)';
  const labelColor = cssVar('--text-muted') || '#888888';
  const chartFont = { family: CHART_FONT_FAMILY };

  _renderPlaysOverTime(buckets, bucketCounts, gridColor, labelColor, chartFont);
  _renderContentTypeDonut(contentType, totalPlays);
  _renderWatchTime(buckets, bucketHours, gridColor, labelColor, chartFont);
  _renderPlatformDonut(topPlatforms, totalPlays);
}

/**
 * Destroy all existing stats chart instances and re-render from cached data.
 * Called when the user toggles the theme.
 */
export function rebuildStatsCharts() {
  _destroyChart('statsPlaysChartInstance');
  _destroyChart('statsContentTypeChartInstance');
  _destroyChart('statsAvgDurationChartInstance');
  _destroyChart('statsPlatformChartInstance');

  renderStatsCharts();

  if (state.statsAggregated?.hourBuckets) {
    renderStatsHeatmap(state.statsAggregated.hourBuckets);
  }
}

/**
 * Render the Peak Viewing Hours heatmap.
 * @param {number[]} hourBuckets - 24-element array of play counts by hour.
 */
export function renderStatsHeatmap(hourBuckets) {
  const hm = document.getElementById('statsHeatmap');
  const hml = document.getElementById('statsHeatmapLegend');
  if (!hm) return;

  const maxH = Math.max(...hourBuckets, 1);
  const accentRgb = cssVar('--accent-rgb') || '229, 160, 13';

  const cells = hourBuckets.slice(0, 24).map((plays, i) => {
    const intensity = plays / maxH;
    // Reserve a faint floor so empty cells are still visible.
    const alpha = plays === 0 ? 0.03 : 0.05 + intensity * 0.95;
    const hourLabel = i === 0 ? '12am' : i < 12 ? `${i}am` : i === 12 ? '12pm' : `${i - 12}pm`;
    const tip = `${hourLabel}: ${plays} play${plays !== 1 ? 's' : ''}`;
    return html`<div
      class="stats-heatmap-cell"
      style=${styleMap({ 'background-color': `rgba(${accentRgb}, ${alpha})` })}
      title=${tip}
    ></div>`;
  });
  renderInto(cells, hm);

  if (hml) {
    hml.style.background = `linear-gradient(to right, rgba(${accentRgb}, 0.03), rgba(${accentRgb}, 1))`;
  }
}

// ── Private render helpers ────────────────────────────────────────────────────

/** Destroy and null a named chart instance on `state`. */
function _destroyChart(key) {
  if (state[key]) {
    state[key].destroy();
    state[key] = null;
  }
}

/** Plays Over Time - bar chart */
function _renderPlaysOverTime(buckets, bucketCounts, gridColor, labelColor, chartFont) {
  const ctx = document.getElementById('statsPlaysChart');
  if (!ctx) return;

  _destroyChart('statsPlaysChartInstance');
  state.statsPlaysChartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: buckets.map((b) => b.label),
      datasets: [
        {
          label: 'Plays',
          data: bucketCounts,
          backgroundColor: `rgba(${cssVar('--accent-rgb') || '229,160,13'}, 0.75)`,
          borderRadius: 4,
          borderSkipped: false,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: ([item]) => buckets[item.dataIndex].title,
            label: (ctx) => `${ctx.raw} play${ctx.raw !== 1 ? 's' : ''}`,
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            color: labelColor,
            font: { ...chartFont, size: 10 },
            maxRotation: 45,
            autoSkip: true,
            autoSkipPadding: 20,
          },
        },
        y: {
          grid: { color: gridColor },
          ticks: { precision: 0, color: labelColor, font: { ...chartFont, size: 10 } },
          beginAtZero: true,
          grace: '10%',
        },
      },
    },
  });
}

/** Content Type - doughnut chart */
function _renderContentTypeDonut(contentType, totalPlays) {
  const ctx = document.getElementById('statsContentTypeChart');
  if (!ctx) return;

  _destroyChart('statsContentTypeChartInstance');

  const rawLabels = ['Movies', 'TV Episodes', 'Music', 'Other'];
  const rawData = [contentType.movie, contentType.episode, contentType.track, contentType.other];
  const rawColors = [
    cssVar('--accent') || '#e5a00d',
    cssVar('--success-fg') || '#4ade80',
    cssVar('--chart-purple') || '#9c6fe4',
    cssVar('--text-muted') || '#888888',
  ];

  // Only include categories that have data, then sort descending by value.
  const combined = [];
  rawLabels.forEach((l, i) => {
    if (rawData[i] > 0) {
      combined.push({ label: l, value: rawData[i], color: rawColors[i] });
    }
  });

  combined.sort((a, b) => b.value - a.value);

  const labels = [],
    data = [],
    colors = [];
  if (combined.length === 0) {
    labels.push('No data');
    data.push(1);
    colors.push(cssVar('--divider') || '#333333'); // canvas can't read CSS variables
  } else {
    combined.forEach((item) => {
      labels.push(item.label);
      data.push(item.value);
      colors.push(item.color);
    });
  }

  state.statsContentTypeChartInstance = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{ data, backgroundColor: colors, borderWidth: 0, hoverOffset: 0 }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '70%',
      animation: false,
      plugins: {
        legend: { display: false },
        tooltip: { enabled: false },
      },
    },
  });

  // Inline legend.
  const legendEl = document.getElementById('statsContentLegend');
  if (legendEl) {
    renderInto(
      labels.map((lbl, i) =>
        legendItem(trusted(getContentIcon(lbl)), lbl, colors[i], data[i], totalPlays),
      ),
      legendEl,
    );
  }
}

/** Watch Time - area line chart */
function _renderWatchTime(buckets, bucketHours, gridColor, labelColor, chartFont) {
  const ctx = document.getElementById('statsAvgDurationChart');
  if (!ctx) return;

  _destroyChart('statsAvgDurationChartInstance');

  const purple = cssVar('--chart-purple') || '#9c6fe4';
  const purpleFill = cssVar('--chart-purple-fill') || 'rgba(156,111,228,0.08)';

  state.statsAvgDurationChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: buckets.map((b) => b.label),
      datasets: [
        {
          label: 'Watch Time (hours)',
          data: bucketHours,
          borderColor: purple,
          backgroundColor: purpleFill,
          borderWidth: 2,
          tension: 0.35,
          fill: true,
          pointRadius: 0,
          pointHoverRadius: 4,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: ([item]) => buckets[item.dataIndex].title,
            label: (ctx) => `${ctx.raw} hr${ctx.raw !== 1 ? 's' : ''}`,
          },
        },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            color: labelColor,
            font: { ...chartFont, size: 10 },
            maxRotation: 45,
            autoSkip: true,
            autoSkipPadding: 20,
          },
        },
        y: {
          grid: { color: gridColor },
          ticks: { color: labelColor, font: { ...chartFont, size: 10 } },
          beginAtZero: true,
          grace: '10%',
        },
      },
    },
  });
}

/** Platform Breakdown - doughnut chart */
function _renderPlatformDonut(topPlatforms, totalPlays) {
  const ctx = document.getElementById('statsPlatformChart');

  const pLeg = document.getElementById('statsPlatformLegend');
  if (!ctx) return;

  // With no data, hide the canvas (keeping it for the next refresh) and say so.
  setVisible(ctx, topPlatforms.length > 0);
  if (topPlatforms.length === 0) {
    _destroyChart('statsPlatformChartInstance');
    if (pLeg) {
      renderInto(html`<div class="empty-state"><span>No platform data</span></div>`, pLeg);
    }
    return;
  }

  _destroyChart('statsPlatformChartInstance');

  const palette = [
    cssVar('--accent') || '#e5a00d',
    cssVar('--success-fg') || '#4ade80',
    cssVar('--chart-purple') || '#9c6fe4',
    cssVar('--error-fg') || '#f87171',
    cssVar('--chart-blue') || '#3b9dd2',
    '#f0a500',
  ];

  const platLabels = topPlatforms.map(([p]) => p);
  const platData = topPlatforms.map(([, c]) => c);
  const platColors = platLabels.map((_, i) => palette[i % palette.length]);

  state.statsPlatformChartInstance = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: platLabels,
      datasets: [{ data: platData, backgroundColor: platColors, borderWidth: 0, hoverOffset: 0 }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '70%',
      animation: false,
      plugins: {
        legend: { display: false },
        tooltip: { enabled: false },
      },
    },
  });

  if (pLeg) {
    renderInto(
      platLabels.map((lbl, i) =>
        legendItem(trusted(getPlatformIcon(lbl)), lbl, platColors[i], platData[i], totalPlays),
      ),
      pLeg,
    );
  }
}

/** One row of a doughnut chart's legend. */
function legendItem(icon, label, color, value, totalPlays) {
  const pct = totalPlays > 0 ? ((value / totalPlays) * 100).toFixed(1) : '0.0';
  return html`
    <div class="stats-legend-item">
      <div style=${styleMap({ color })} class="stats-legend-icon">${icon}</div>
      <span class="stats-legend-label">${label}</span>
      <span class="stats-legend-val"
        >${value.toLocaleString()}
        <span class="text-muted" style="font-weight:400">(${pct}%)</span></span
      >
    </div>
  `;
}
