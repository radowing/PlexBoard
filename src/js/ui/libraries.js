// ── LIBRARIES UI MODULE ───────────────────────────────────────────────────────
// The Libraries card of the Overview: how large each library is, when they were
// last scanned, and a button that scans them all.

import { state } from '../state.js';
import { serverGet } from '../http.js';
import { formatRelativeTime } from '../utils.js';
import { fetchRecentlyAdded } from './recentlyAdded.js';
import { html, renderInto, styleMap } from './lit.js';
import { tip } from './tooltip.js';

/** Per type of library: its colour, the same as in Stats, and what it counts. */
const KINDS = {
  movie: { color: 'var(--type-movie)', unit: 'movie' },
  show: { color: 'var(--type-episode)', unit: 'show' },
  artist: { color: 'var(--type-track)', unit: 'artist' },
};
const OTHER_KIND = { color: 'var(--type-other)', unit: 'item' };
const kindOf = (library) => KINDS[library.type] || OTHER_KIND;

const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? '' : 's'}`;

/** Counts sign-outs, so an answer from the server before is not shown. */
let visit = 0;

const el = (id) => document.getElementById(id);

// ── Fetch & Render ────────────────────────────────────────────────────────────

/**
 * Fetch the libraries, then their sizes in parallel, and show them.
 * @param {boolean} [force=false] - When true, re-fetches even if data is cached.
 */
export async function fetchLibraries(force = false) {
  if (state.connectionStatus !== 'connected') return;
  if (!force && state.librariesLoaded) return;
  const current = visit;

  try {
    const data = await serverGet('/library/sections');
    if (current !== visit) return;
    const libraries = data.MediaContainer.Directory || [];
    state.librariesCache = libraries;
    state.librariesLoaded = true;

    await Promise.all(
      libraries.map(async (lib) => {
        try {
          const sizeData = await serverGet(`/library/sections/${encodeURIComponent(lib.key)}/all`, {
            'X-Plex-Container-Start': 0,
            'X-Plex-Container-Size': 0,
          });
          lib.itemCount = sizeData.MediaContainer.totalSize || sizeData.MediaContainer.size || 0;
        } catch (e) {
          console.warn('Failed to fetch size for library:', lib.key, e);
        }
      }),
    );
    if (current === visit) renderLibraries(libraries);
  } catch (err) {
    console.error('Fetch libraries failed:', err);
    if (current === visit) el('librariesSummary').textContent = 'could not be loaded';
  }
}

/** Forget the libraries: the next sign-in may be to another server. */
export function resetLibraries() {
  visit++;
  state.librariesCache = [];
  state.librariesLoaded = false;
  el('librariesSummary').textContent = '';
  renderInto('', el('librariesBar'));
  renderInto('', el('librariesList'));
}

/** The largest first; one whose size is unknown shows a dash. */
function renderLibraries(libraries) {
  const total = libraries.reduce((sum, lib) => sum + (lib.itemCount || 0), 0);
  const scannedAt = Math.max(0, ...libraries.map((lib) => lib.scannedAt || 0));
  el('librariesSummary').textContent =
    `${plural(total, 'item')}, ${scannedAt ? `scanned ${formatRelativeTime(scannedAt).replace(/^[JY]/, (c) => c.toLowerCase())}` : 'never scanned'}`;

  const sorted = [...libraries].sort((a, b) => (b.itemCount || 0) - (a.itemCount || 0));
  const sizeOf = (lib) =>
    lib.itemCount === undefined ? '-' : plural(lib.itemCount, kindOf(lib).unit);
  const libraryTip = (lib) => ({
    title: lib.title,
    value: sizeOf(lib),
    rows: [
      {
        color: kindOf(lib).color,
        label: 'Of all items',
        value: `${(((lib.itemCount || 0) / total) * 100 || 0).toFixed(1)}%`,
        share: (lib.itemCount || 0) / total || 0,
      },
      ...(lib.scannedAt ? [{ label: 'Scanned', value: formatRelativeTime(lib.scannedAt) }] : []),
    ],
  });

  renderInto(
    sorted
      .filter((lib) => lib.itemCount > 0)
      .map(
        (lib) =>
          html`<span
            style=${styleMap({ 'flex-grow': lib.itemCount, background: kindOf(lib).color })}
            ${tip(() => libraryTip(lib))}
          ></span>`,
      ),
    el('librariesBar'),
  );
  renderInto(
    libraries.length === 0
      ? html`<li class="overview-message">No libraries on this server</li>`
      : sorted.map(
          (lib) => html`
            <li class="library-row" ${tip(() => libraryTip(lib))}>
              <span
                class="legend-swatch"
                style=${styleMap({ background: kindOf(lib).color })}
              ></span>
              <span class="library-name">${lib.title}</span>
              <span class="library-size">${sizeOf(lib)}</span>
            </li>
          `,
        ),
    el('librariesList'),
  );
}

// ── Scan all libraries ────────────────────────────────────────────────────────

/**
 * Ask Plex to scan every library. The button is disabled meanwhile, so that a
 * second click can't start a second scan.
 */
export async function scanAllLibraries() {
  if (state.librariesCache.length === 0) return;

  const btn = el('btn-scan-all');
  const label = btn.textContent;
  const current = visit;
  btn.disabled = true;
  btn.textContent = 'Scanning…';

  const scans = await Promise.allSettled(
    state.librariesCache.map((lib) =>
      serverGet(`/library/sections/${encodeURIComponent(lib.key)}/refresh`, null, {
        responseType: 'none',
        retries: 0, // a retry could start a second scan
      }),
    ),
  );
  const failed = scans.filter(({ status }) => status === 'rejected');
  failed.forEach(({ reason }) => console.error('Scanning a library failed:', reason));
  if (failed.length > 0) {
    btn.textContent =
      failed.length === scans.length ? 'Scan failed' : `${failed.length} of ${scans.length} failed`;
  }

  // Give Plex a few seconds to start the scan before asking what is new.
  setTimeout(() => {
    btn.disabled = false;
    btn.textContent = label;
    if (current !== visit) return;
    fetchLibraries(true);
    fetchRecentlyAdded();
  }, 4000);
}
