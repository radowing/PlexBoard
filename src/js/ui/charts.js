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
import { escapeHtml } from '../utils.js';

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

  const { dayLabels, dayCounts, contentType, totalPlays, hoursPerDay, topPlatforms } =
    state.statsAggregated;

  const isLight = document.body.classList.contains('light-theme');
  const gridColor = isLight ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.05)';
  const labelColor = cssVar('--text-muted') || '#888888';
  const chartFont = { family: CHART_FONT_FAMILY };

  _renderPlaysOverTime(dayLabels, dayCounts, gridColor, labelColor, chartFont);
  _renderContentTypeDonut(contentType, totalPlays);
  _renderDailyWatchTime(dayLabels, hoursPerDay, gridColor, labelColor, chartFont);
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

  let html = '';
  for (let i = 0; i < 24; i++) {
    const plays = hourBuckets[i];
    const intensity = plays / maxH;

    // Reserve a faint floor so empty cells are still visible.
    const alpha = plays === 0 ? 0.03 : 0.05 + intensity * 0.95;
    const color = `rgba(${accentRgb}, ${alpha})`;

    const hourLabel = i === 0 ? '12am' : i < 12 ? `${i}am` : i === 12 ? '12pm' : `${i - 12}pm`;
    const tip = `${hourLabel}: ${plays} play${plays !== 1 ? 's' : ''}`;

    html += `<div class="stats-heatmap-cell" style="background-color: ${color}" title="${tip}"></div>`;
  }
  hm.innerHTML = html;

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
function _renderPlaysOverTime(dayLabels, dayCounts, gridColor, labelColor, chartFont) {
  const ctx = document.getElementById('statsPlaysChart');
  if (!ctx) return;

  _destroyChart('statsPlaysChartInstance');
  state.statsPlaysChartInstance = new Chart(ctx, {
    type: 'bar',
    data: {
      labels: dayLabels,
      datasets: [
        {
          label: 'Plays',
          data: dayCounts,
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
    colors.push('var(--divider)');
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
    legendEl.innerHTML = labels
      .map((lbl, i) => {
        const val = data[i];
        const pct = totalPlays > 0 ? ((val / totalPlays) * 100).toFixed(1) : '0.0';
        return `
        <div class="stats-legend-item">
          <div style="color:${colors[i]}; display:flex; align-items:center; justify-content:center; width:14px; height:14px; flex-shrink:0;">
            ${getContentIcon(lbl)}
          </div>
          <span class="stats-legend-label">${escapeHtml(lbl)}</span>
          <span class="stats-legend-val">${val} <span class="text-muted" style="font-weight:400">(${pct}%)</span></span>
        </div>
      `;
      })
      .join('');
  }
}

/** Daily Watch Time - area line chart */
function _renderDailyWatchTime(dayLabels, hoursPerDay, gridColor, labelColor, chartFont) {
  const ctx = document.getElementById('statsAvgDurationChart');
  if (!ctx) return;

  _destroyChart('statsAvgDurationChartInstance');

  const purple = cssVar('--chart-purple') || '#9c6fe4';
  const purpleFill = cssVar('--chart-purple-fill') || 'rgba(156,111,228,0.08)';

  state.statsAvgDurationChartInstance = new Chart(ctx, {
    type: 'line',
    data: {
      labels: dayLabels,
      datasets: [
        {
          label: 'Watch Time (hours)',
          data: hoursPerDay,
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
          callbacks: { label: (ctx) => `${ctx.raw} hr${ctx.raw !== 1 ? 's' : ''}` },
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

  if (!ctx || topPlatforms.length === 0) {
    if (ctx) {
      ctx.parentElement.innerHTML = '<div class="empty-state"><span>No platform data</span></div>';
    }
    const pLeg = document.getElementById('statsPlatformLegend');
    if (pLeg) pLeg.innerHTML = '';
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

  const pLeg = document.getElementById('statsPlatformLegend');
  if (pLeg) {
    pLeg.innerHTML = platLabels
      .map((lbl, i) => {
        const val = platData[i];
        const pct = totalPlays > 0 ? ((val / totalPlays) * 100).toFixed(1) : '0.0';
        return `
        <div class="stats-legend-item">
          <div style="color:${platColors[i]}; display:flex; align-items:center; justify-content:center; width:14px; height:14px; flex-shrink:0;">
            ${getPlatformIcon(lbl)}
          </div>
          <span class="stats-legend-label">${escapeHtml(lbl)}</span>
          <span class="stats-legend-val">${val} <span class="text-muted" style="font-weight:400">(${pct}%)</span></span>
        </div>
      `;
      })
      .join('');
  }
}
