// ── HISTORY TAB MODULE ────────────────────────────────────────────────────────
// The watch history, a page at a time, grouped by day.
//
// Without filters, or with only a user picked, each page comes straight from
// the server. Plex can't search its history, so the other filters work on the
// plays in the browser (see plays.js): the first search downloads the history,
// later ones only what is new.

import { state, HISTORY_LIMIT } from '../state.js';
import {
  fetchDevices,
  ensureAccountsMapLoaded,
  ensureCurrentAccountIdsLoaded,
  resolveAccountName,
  fetchDurations,
  fetchMissingDurations,
  getItemDuration,
  showKeyOf,
} from '../plex/api.js';
import { emit } from '../events.js';
import { fetchPlaysPage, loadPlays } from '../data/plays.js';
import {
  NO_FILTERS,
  filterPlays,
  groupByDay,
  isFiltered,
  needsLocalPlays,
  playTitles,
  posterOf,
} from '../data/historyFilters.js';
import { rangeStartSec } from '../data/statsRanges.js';
import { knownDurationSec } from '../data/statsAggregate.js';
import { formatDuration, localDateKey } from '../utils.js';
import { userAvatar } from './shared/avatar.js';
import { setVisible } from './shared/core.js';
import { html, renderInto } from './shared/lit.js';
import { posterImage, posterPathOf, rememberPosters, retryPosters } from './shared/savedPosters.js';

const SEARCH_DELAY_MS = 250;

/**
 * Counts the loads. Only the newest may render, so quick page or filter
 * changes can't be overwritten by a slower, older answer.
 */
let loadSeq = 0;
let searchTimer = null;

const el = (id) => document.getElementById(id);

// ── Loading ───────────────────────────────────────────────────────────────────

/**
 * The plays in the browser since `sinceSec`, kept while the filters change.
 * `state.historyPlays` is emptied when there may be new ones.
 */
async function localPlays(sinceSec, isCancelled) {
  if (!state.historyPlays || state.historyPlays.sinceSec > sinceSec) {
    const { rows } = await loadPlays(sinceSec, { isCancelled });
    if (!isCancelled()) state.historyPlays = { sinceSec, rows };
    return rows;
  }
  return state.historyPlays.rows;
}

/** Every play that matches the filters, newest first. */
async function matchingPlays(filters, isCancelled = () => false) {
  const now = new Date();
  return filterPlays(
    await localPlays(rangeStartSec(filters.range, now), isCancelled),
    filters,
    now,
  );
}

/**
 * One page of what the filters leave, with the lengths, posters and years that
 * the history itself lacks.
 * @returns {Promise<{ rows: object[], total: number }>}
 */
async function loadPage(page, filters, isCancelled) {
  const start = (page - 1) * HISTORY_LIMIT;
  let rows;
  let total;
  if (needsLocalPlays(filters)) {
    const matches = await matchingPlays(filters, isCancelled);
    rows = matches.slice(start, start + HISTORY_LIMIT);
    total = matches.length;
  } else {
    ({ records: rows, total } = await fetchPlaysPage(start, HISTORY_LIMIT, filters.user));
  }

  const incomplete = rows.filter(
    (row) =>
      state.durationCache[row.ratingKey] === undefined ||
      (!posterOf(row) && state.thumbCache[row.ratingKey] === undefined) ||
      (row.type === 'movie' && !row.year && state.yearCache[row.ratingKey] === undefined),
  );
  await fetchMissingDurations(
    incomplete.map((row) => row.ratingKey),
    true,
  );
  // An episode that is gone can still have the poster of its show.
  await fetchMissingDurations(rows.filter((row) => !posterPathOf(row)).map(showKeyOf), true);
  await fetchDurations(rows, isCancelled);
  rememberPosters(rows);
  retryPosters();
  return { rows, total };
}

const loadNames = () =>
  Promise.all([fetchDevices(), ensureAccountsMapLoaded(), ensureCurrentAccountIdsLoaded()]);

/**
 * Load and show the current page.
 * @param {{ quiet?: boolean }} [options] - quiet: nobody asked for it, so the
 *   list on screen stays as it is until the new one is here, or if that fails.
 */
export async function fetchHistory({ quiet = false } = {}) {
  if (state.connectionStatus !== 'connected') return;

  const filters = { ...state.historyFilters };
  const isFirstPage = state.historyPage === 1 && !isFiltered(filters);
  syncFilterControls();

  // Loaded in the background at startup: show it straight away.
  if (state.historyCacheLoaded && isFirstPage) {
    loadSeq++;
    renderHistory();
    return;
  }

  const seq = ++loadSeq;
  const isCancelled = () => seq !== loadSeq;
  if (!quiet) showLoading();

  try {
    await loadNames();
    if (isCancelled()) return;
    syncFilterControls();

    const { rows, total } = await loadPage(state.historyPage, filters, isCancelled);
    if (isCancelled()) return;
    state.historyCached = rows;
    state.historyTotalCount = total;
    state.historyCacheLoaded = isFirstPage;
    renderHistory();
  } catch (err) {
    if (isCancelled()) return;
    console.error('Fetch watch history failed:', err);
    if (quiet) return;
    state.historyCached = [];
    state.historyCacheLoaded = false;
    renderMessage(html`<p class="text-error">Failed to load watch history. Check connection.</p>`);
  }
}

/** Load the first page in the background, so the tab opens at once. */
export async function prefetchHistory() {
  if (state.connectionStatus !== 'connected' || state.historyCacheLoaded) return;
  if (state.activeTab === 'history') {
    // Opened before the app was connected: it is still waiting for its plays.
    if (el('historyList').children.length === 0) fetchHistory();
    return;
  }
  if (isFiltered(state.historyFilters)) return;

  const seq = ++loadSeq;
  try {
    await loadNames();
    const { rows, total } = await loadPage(1, NO_FILTERS, () => seq !== loadSeq);
    if (seq !== loadSeq) return;
    state.historyCached = rows;
    state.historyTotalCount = total;
    state.historyCacheLoaded = true;
    syncFilterControls();
  } catch (err) {
    // The tab loads it when it opens.
    console.warn('[PlexBoard] History prefetch failed:', err);
  }
}

/** Forget the loaded plays: there is a new one, or another server. */
function forgetHistory() {
  state.historyCacheLoaded = false;
  state.historyPlays = null;
}

/** The server's history has changed: show it now, or when the tab opens. */
export function refreshHistory() {
  forgetHistory();
  if (state.activeTab !== 'history') return;
  const list = el('historyList');
  // A load the user is waiting for starts again, and still says so.
  const isWaiting = list.getAttribute('aria-busy') === 'true' || !list.querySelector('.play-row');
  fetchHistory({ quiet: !isWaiting });
}

/** Back to the start, for the next sign-in. */
export function resetHistory() {
  loadSeq++;
  forgetHistory();
  state.historyCached = [];
  state.historyPage = 1;
  state.historyFilters = { ...NO_FILTERS };
  syncFilterControls();
  renderInto('', el('historyList'));
}

// ── Filters ───────────────────────────────────────────────────────────────────

/**
 * Change some of the filters and go back to the first page.
 * @param {Partial<import('../data/historyFilters.js').HistoryFilters>} changes
 */
export function setHistoryFilters(changes) {
  clearTimeout(searchTimer);
  Object.assign(state.historyFilters, changes);
  state.historyPage = 1;
  emit('route');
  fetchHistory();
}

/**
 * Set the filters for when the tab opens. The page stays when they are the same.
 * @param {import('../data/historyFilters.js').HistoryFilters} filters
 */
export function openHistoryFilters(filters) {
  if (Object.keys(filters).every((key) => state.historyFilters[key] === filters[key])) return;
  clearTimeout(searchTimer);
  state.historyFilters = { ...filters };
  state.historyPage = 1;
}

/** Search once the typing pauses. */
export function searchHistory(search) {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => setHistoryFilters({ search }), SEARCH_DELAY_MS);
}

export const clearHistoryFilters = () => setHistoryFilters(NO_FILTERS);

/** Show the current filters in the controls. */
function syncFilterControls() {
  const { user, type, range, search } = state.historyFilters;
  renderUserOptions(user);
  el('historyUserFilter').value = user;
  el('historyTypeFilter').value = type;
  el('historyRangeFilter').value = range;
  const input = el('historySearch');
  // Not while someone is typing: their next letters are on the way.
  if (document.activeElement !== input) input.value = search;
  setVisible(el('btnClearHistoryFilters'), isFiltered(state.historyFilters));
}

/**
 * Offer everyone who can use the server now, not just who is on this page.
 * Values are Plex account IDs.
 * @param {string} selected - Listed in any case: Stats can point to someone
 *   who no longer has access.
 */
function renderUserOptions(selected) {
  const current = state.currentAccountIds;
  const names = new Map(); // name -> account ID
  for (const [id, name] of Object.entries(state.accountsMap)) {
    // Account 0 is another ID of the owner, account 1.
    if (id === '0' || !name) continue;
    if (id === selected) names.set(name, id);
    else if (!names.has(name) && (!current || current.has(id))) names.set(name, id);
  }
  const accounts = [...names].sort(([a], [b]) => a.localeCompare(b));
  renderInto(
    html`<option value="">All users</option>
      ${accounts.map(([name, id]) => html`<option value=${id}>${name}</option>`)}`,
    el('historyUserFilter'),
  );
}

// ── Rendering ─────────────────────────────────────────────────────────────────

/** Dim the list while the next one loads; with nothing to dim, show bones. */
function showLoading() {
  const list = el('historyList');
  list.setAttribute('aria-busy', 'true');
  if (list.querySelector('.play-row')) {
    list.classList.add('is-stale');
    return;
  }
  renderInto(
    html`<div class="history-day">
      ${Array.from({ length: 8 }, () => html`<div class="skeleton-pulse play-skeleton"></div>`)}
    </div>`,
    list,
  );
}

function renderList(content) {
  const list = el('historyList');
  list.classList.remove('is-stale');
  list.setAttribute('aria-busy', 'false');
  renderInto(content, list);
}

/** Say something in place of the list. */
function renderMessage(message) {
  renderList(html`<div class="history-day history-message">${message}</div>`);
  el('historyCount').textContent = '';
  setVisible(el('historyPager'), state.historyPage > 1); // keep the way back
}

/** Draw the list again, now that a profile picture turned up. */
export function refreshHistoryPictures() {
  if (el('historyList').querySelector('.play-row')) renderHistory();
}

/** Render the page in `state.historyCached` and the pager. */
function renderHistory() {
  const total = state.historyTotalCount;
  if (state.historyCached.length === 0) {
    renderMessage(
      isFiltered(state.historyFilters)
        ? html`<p>No plays match these filters.</p>
            <button type="button" class="btn-secondary" @click=${clearHistoryFilters}>
              Clear filters
            </button>`
        : html`<p>Nothing has been played yet.</p>`,
    );
    return;
  }

  renderList(
    groupByDay(state.historyCached).map(
      ({ label, rows }) => html`
        <h3 class="history-day-label">${label}</h3>
        <ol class="history-day">
          ${rows.map(playRow)}
        </ol>
      `,
    ),
  );

  const pages = Math.max(1, Math.ceil(total / HISTORY_LIMIT));
  el('historyCount').textContent = `- ${total.toLocaleString()} ${total === 1 ? 'play' : 'plays'}`;
  el('historyPaginationLabel').textContent =
    `Page ${state.historyPage.toLocaleString()} of ${pages.toLocaleString()}`;
  el('btnPrevHistory').disabled = state.historyPage === 1;
  el('btnNextHistory').disabled = state.historyPage >= pages;
  setVisible(el('historyPager'), pages > 1);
}

/** The name of who watched, which opens their page. */
function userName({ accountID }, name) {
  if (accountID === undefined) return html`<span class="play-user-name">${name}</span>`;
  // Account 0 is another ID of the owner, account 1.
  const user = String(accountID || 1);
  return html`<button
    type="button"
    class="play-user-name"
    aria-label=${`${name}: open their page`}
    @click=${() => emit('showUser', user)}
  >
    ${name}
  </button>`;
}

const deviceOf = (row) => state.devicesMap[row.deviceID]?.name || row.device || '';

function playRow(row) {
  const { title, subtitle } = playTitles(row, row.year || state.yearCache[row.ratingKey]);
  const user = resolveAccountName(row);
  const device = deviceOf(row) || 'Unknown player';
  const watched = row.viewedAt ? new Date(row.viewedAt * 1000) : null;
  const isEstimate = knownDurationSec(row, state.durationCache) === null;

  return html`
    <li class="play-row">
      <div class="play-poster">${posterImage(row, refreshHistoryPictures)}</div>
      <div class="play-title">
        <span class="play-title-main" title=${title}>${title}</span>
        <span class="play-title-sub" title=${subtitle}>${subtitle}</span>
      </div>
      <span class="play-user" title=${user}>
        ${userAvatar(user, state.accountThumbs[row.accountID])}${userName(row, user)}
      </span>
      <span class="play-device" title=${device}>${device}</span>
      <time
        class="play-time"
        datetime=${watched ? watched.toISOString() : ''}
        title=${watched ? watched.toLocaleString() : ''}
        >${watched ? watched.toLocaleTimeString(undefined, { timeStyle: 'short' }) : '-'}</time
      >
      <span
        class="play-duration"
        title=${isEstimate ? 'Estimated: the server no longer has this title' : 'Length of the title'}
        >${isEstimate ? '~' : ''}${formatDuration(getItemDuration(row), 'sec')}</span
      >
    </li>
  `;
}

export function changeHistoryPage(direction) {
  state.historyPage = Math.max(1, state.historyPage + direction);
  el('view-history').closest('.main-content').scrollTo({ top: 0 });
  fetchHistory();
}

// ── CSV export ────────────────────────────────────────────────────────────────

/** Quote a CSV field; one a spreadsheet would run as a formula gets a ' first. */
function csvField(value) {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** Download every play the filters leave, not just the page on screen. */
export async function exportHistoryCSV() {
  const button = el('btnExportCSV');
  if (button.disabled || state.connectionStatus !== 'connected') return;
  button.disabled = true;
  const label = el('exportCSVLabel');
  label.textContent = 'Exporting…';

  try {
    await loadNames();
    const rows = await matchingPlays({ ...state.historyFilters });
    await fetchDurations(rows);

    const lines = rows.map((row) => {
      const { title, subtitle } = playTitles(row, row.year || state.yearCache[row.ratingKey]);
      const watched = row.viewedAt ? new Date(row.viewedAt * 1000).toLocaleString() : '';
      const minutes = (getItemDuration(row) / 60).toFixed(1);
      return [title, subtitle, resolveAccountName(row), watched, minutes, deviceOf(row)]
        .map(csvField)
        .join(',');
    });
    download(
      ['Title,Subtitle,User,Date Watched,Duration (min),Device', ...lines].join('\n'),
      `plexboard-history-${localDateKey(new Date())}.csv`,
    );
    label.textContent = 'Export CSV';
  } catch (err) {
    console.error('CSV export failed:', err);
    label.textContent = 'Export failed';
  } finally {
    button.disabled = false;
  }
}

function download(text, fileName) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8;' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
