// ── LIBRARIES UI MODULE ───────────────────────────────────────────────────────
// Fetches Plex library sections and renders the composition bar and legend.
// Library counts are retrieved in parallel to minimise total load time.

import { state } from '../state.js';
import { getPlexHeaders } from '../api.js';
import { formatRelativeTime, escapeHtml } from '../utils.js';

/**
 * Ordered chart palette sourced from CSS custom properties.
 * Falls back to matching hex values if the property is unavailable.
 * @returns {string[]}
 */
function getLibraryPalette() {
  const cs = getComputedStyle(document.body);
  const v = (prop, fallback) => cs.getPropertyValue(prop).trim() || fallback;
  return [
    v('--accent', '#e5a00d'),
    v('--success-fg', '#4ade80'),
    v('--chart-blue', '#3b9dd2'),
    v('--chart-purple', '#9c6fe4'),
    '#ec4899',
    v('--error-fg', '#f87171'),
    '#06b6d4',
    '#f97316',
  ];
}

// ── Fetch & Render ────────────────────────────────────────────────────────────

/**
 * Fetch all library sections and populate:
 *  - The KPI badge (number of libraries).
 *  - The composition bar and legend in the Overview tab.
 *  - The total item count and last-scanned timestamp.
 *
 * @param {boolean} [force=false] - When true, re-fetches even if data is cached.
 */
export async function fetchLibraries(force = false) {
  if (state.connectionStatus !== 'connected') return;
  if (!force && state.librariesLoaded) return;

  try {
    const res = await fetch(`${state.plexUrl}/library/sections?X-Plex-Token=${state.plexToken}`, {
      headers: getPlexHeaders(),
    });

    if (!res.ok) throw new Error('API_ERROR');
    const data = await res.json();

    const libraries = data.MediaContainer.Directory || [];
    state.librariesCache = libraries;
    state.librariesLoaded = true;

    state.DOM.kpiLibraries.textContent = libraries.length;

    const totalCountSpan = document.getElementById('lib-total-count');
    if (totalCountSpan) totalCountSpan.textContent = libraries.length;

    // ── Fetch per-library item counts in parallel ─────────────────────────────
    let totalItems = 0;
    let latestScannedAt = 0;

    await Promise.all(
      libraries.map(async (lib) => {
        if (lib.scannedAt && lib.scannedAt > latestScannedAt) {
          latestScannedAt = lib.scannedAt;
        }
        try {
          const sizeRes = await fetch(
            `${state.plexUrl}/library/sections/${lib.key}/all` +
              `?X-Plex-Container-Start=0&X-Plex-Container-Size=0&X-Plex-Token=${state.plexToken}`,
            { headers: getPlexHeaders() },
          );
          if (sizeRes.ok) {
            const sizeData = await sizeRes.json();
            const count = sizeData.MediaContainer.totalSize || sizeData.MediaContainer.size || 0;
            lib.itemCount = count;
            totalItems += count;
          }
        } catch (e) {
          console.warn('Failed to fetch size for library:', lib.key, e);
        }
      }),
    );

    // ── Update summary elements ───────────────────────────────────────────────
    const countAllSpan = document.getElementById('lib-count-all');
    const scannedAllSpan = document.getElementById('lib-scanned-all');

    if (countAllSpan) countAllSpan.textContent = totalItems.toLocaleString();
    if (scannedAllSpan) {
      scannedAllSpan.textContent =
        latestScannedAt > 0 ? formatRelativeTime(latestScannedAt) : 'Never';
    }

    // ── Composition bar & legend ──────────────────────────────────────────────
    _renderCompositionBar(libraries, totalItems);
  } catch (err) {
    console.error('Fetch libraries failed:', err);
    const countAllSpan = document.getElementById('lib-count-all');
    if (countAllSpan) countAllSpan.textContent = 'Error';
  }
}

// ── Scan all libraries ────────────────────────────────────────────────────────

/**
 * Trigger a metadata refresh scan on every cached library in parallel.
 * The scan button is disabled during the operation to prevent double-submits.
 */
export async function scanAllLibraries() {
  if (!state.librariesCache || state.librariesCache.length === 0) return;

  const btn = document.getElementById('btn-scan-all');
  const oldContent = btn.innerHTML;

  btn.disabled = true;
  btn.innerHTML = `<span style="font-size: var(--font-md); font-weight: 600; color: var(--text-primary);">Scanning All...</span>`;

  try {
    await Promise.all(
      state.librariesCache.map((lib) =>
        fetch(
          `${state.plexUrl}/library/sections/${lib.key}/refresh?X-Plex-Token=${state.plexToken}`,
          {
            method: 'GET',
            headers: getPlexHeaders(),
          },
        ).catch((err) => {
          console.error(`Scan library ${lib.key} failed in scanAll:`, err);
          return { ok: false };
        }),
      ),
    );

    // Give Plex a few seconds to start the scan before refreshing counts.
    setTimeout(() => {
      btn.disabled = false;
      btn.innerHTML = oldContent;
      state.librariesLoaded = false;
      fetchLibraries(true);
    }, 4000);
  } catch (err) {
    console.error('Scan all libraries failed:', err);
    btn.innerHTML = `<span style="font-size: var(--font-md); font-weight: 600; color: var(--error-fg);">Failed</span>`;
    setTimeout(() => {
      btn.disabled = false;
      btn.innerHTML = oldContent;
    }, 2000);
  }
}

// ── Private helpers ───────────────────────────────────────────────────────────

/**
 * Build and inject the library composition bar and its legend.
 * @param {Array}  libraries  - Array of library section objects.
 * @param {number} totalItems - Grand total item count across all libraries.
 */
function _renderCompositionBar(libraries, totalItems) {
  const compBar = document.getElementById('lib-composition-bar');
  const compLegend = document.getElementById('lib-composition-legend');
  const compTotal = document.getElementById('lib-composition-total');

  if (!compBar || !compLegend) return;

  if (totalItems === 0) {
    compBar.innerHTML = `<div style="width: 100%; background: var(--bg-surface-elevated);"></div>`;
    compLegend.innerHTML = `<span>No items found</span>`;
    if (compTotal) compTotal.textContent = '';
    return;
  }

  if (compTotal) compTotal.textContent = `${totalItems.toLocaleString()} Items`;

  const palette = getLibraryPalette();
  const sortedLibs = [...libraries].sort((a, b) => (b.itemCount || 0) - (a.itemCount || 0));

  let barHtml = '';
  let legendHtml = '';

  sortedLibs.forEach((lib, idx) => {
    const count = lib.itemCount || 0;
    if (count === 0) return;

    const pct = (count / totalItems) * 100;
    const color = palette[idx % palette.length];

    barHtml += `<div style="width: ${pct}%; background-color: ${color}; transition: width 0.3s ease;" title="${escapeHtml(lib.title)}: ${count.toLocaleString()} (${pct.toFixed(1)}%)"></div>`;
    legendHtml += `
      <div class="library-composition-legend-item">
        <div class="library-composition-legend-dot" style="background-color: ${color};"></div>
        <span class="library-composition-legend-label">${escapeHtml(lib.title)}</span>
        <span class="stats-num library-composition-legend-value">${count.toLocaleString()}</span>
      </div>
    `;
  });

  compBar.innerHTML = barHtml;
  compLegend.innerHTML = legendHtml;
}
