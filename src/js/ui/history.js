import { state, HISTORY_LIMIT } from '../state.js';
import {
  getPlexHeaders,
  fetchDevices,
  ensureAccountsMapLoaded,
  ensureCurrentAccountIdsLoaded,
  resolveAccountName,
  fetchMissingDurations,
  getItemDuration,
} from '../api.js';
import { formatRelativeTime, formatDuration, escapeHtml, localDateKey } from '../utils.js';

/** Number of columns in the history table (keep in sync with index.html). */
const HISTORY_COLUMNS = 6;

/**
 * Incremented for every history request. A response is only rendered if it
 * belongs to the latest request, so quick page or filter changes can't be
 * overwritten by a slower, older response.
 */
let historyRequestSeq = 0;

/**
 * Build the history endpoint URL for a page, filtered on the server by
 * account when a user filter is active.
 * @param {number} start - Zero-based offset into the history.
 * @returns {string}
 */
function buildHistoryUrl(start) {
  let url =
    `${state.plexUrl}/status/sessions/history/all?sort=viewedAt:desc` +
    `&X-Plex-Container-Start=${start}&X-Plex-Container-Size=${HISTORY_LIMIT}`;
  if (state.currentHistoryUserFilter) {
    url += `&accountID=${encodeURIComponent(state.currentHistoryUserFilter)}`;
  }
  return `${url}&X-Plex-Token=${state.plexToken}`;
}

/**
 * Fetch one page of history and fill in durations, thumbnails and years that
 * the history endpoint leaves out.
 * @param {number} start
 * @returns {Promise<{ rows: object[], total: number }>}
 */
async function loadHistoryPage(start) {
  const res = await fetch(buildHistoryUrl(start), { headers: getPlexHeaders() });
  if (!res.ok) throw new Error('API_ERROR');
  const data = await res.json();

  const rows = data.MediaContainer.Metadata || [];
  const total = parseInt(data.MediaContainer.totalSize || rows.length, 10);

  const keysToFetch = rows
    .filter(
      (h) =>
        h.ratingKey &&
        (state.durationCache[h.ratingKey] === undefined ||
          (!h.thumb &&
            !h.parentThumb &&
            !h.grandparentThumb &&
            state.thumbCache[h.ratingKey] === undefined) ||
          (h.type !== 'track' && !h.year && state.yearCache[h.ratingKey] === undefined)),
    )
    .map((h) => h.ratingKey);

  await fetchMissingDurations(keysToFetch, true);
  return { rows, total };
}

export async function fetchHistory() {
  if (state.connectionStatus !== 'connected') return;

  const tbody = state.DOM.historyTableBody;
  const isDefaultView = state.historyPage === 1 && !state.currentHistoryUserFilter;

  // If the background prefetch already loaded data, render immediately from cache.
  if (state.historyCacheLoaded && isDefaultView) {
    renderHistory();
    return;
  }

  const requestId = ++historyRequestSeq;

  await Promise.all([fetchDevices(), ensureAccountsMapLoaded(), ensureCurrentAccountIdsLoaded()]);
  updateHistoryUserFilterOptions();
  if (requestId !== historyRequestSeq) return;

  tbody.innerHTML = Array(5)
    .fill(0)
    .map(
      () => `
    <tr>
      <td colspan="${HISTORY_COLUMNS}"><div class="skeleton-pulse skeleton-row"></div></td>
    </tr>
  `,
    )
    .join('');

  try {
    const { rows, total } = await loadHistoryPage((state.historyPage - 1) * HISTORY_LIMIT);
    if (requestId !== historyRequestSeq) return;

    state.historyCached = rows;
    state.historyTotalCount = total;
    // The cache only stands for the default view (page 1, all users).
    state.historyCacheLoaded = isDefaultView;

    renderHistory();
  } catch (err) {
    if (requestId !== historyRequestSeq) return;
    console.error('Fetch watch history failed:', err);
    tbody.innerHTML = `
      <tr>
        <td colspan="${HISTORY_COLUMNS}" class="text-center text-muted p-30">
          <div style="display:flex; flex-direction:column; align-items:center; gap:8px;">
            <svg width="24" height="24" class="text-error" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>
            <span class="text-error">Failed to load watch history. Check connection.</span>
          </div>
        </td>
      </tr>
    `;
  }
}

/**
 * Fetches and caches history data in the background without touching the DOM.
 * Called at app startup so the History tab opens instantly.
 */
export async function prefetchHistory() {
  if (state.connectionStatus !== 'connected') return;
  if (state.historyCacheLoaded) return; // already done

  try {
    await Promise.all([fetchDevices(), ensureAccountsMapLoaded(), ensureCurrentAccountIdsLoaded()]);
    updateHistoryUserFilterOptions();

    const requestId = ++historyRequestSeq;
    const res = await fetch(
      `${state.plexUrl}/status/sessions/history/all?sort=viewedAt:desc&X-Plex-Container-Start=0&X-Plex-Container-Size=${HISTORY_LIMIT}&X-Plex-Token=${state.plexToken}`,
      { headers: getPlexHeaders() },
    );
    if (!res.ok) return; // silently skip on error
    const data = await res.json();

    // Only keep the result if the user hasn't moved off the default view meanwhile.
    if (
      requestId !== historyRequestSeq ||
      state.historyPage !== 1 ||
      state.currentHistoryUserFilter
    )
      return;

    const rows = data.MediaContainer.Metadata || [];
    const keysToFetch = rows
      .filter(
        (h) =>
          h.ratingKey &&
          (state.durationCache[h.ratingKey] === undefined ||
            (!h.thumb &&
              !h.parentThumb &&
              !h.grandparentThumb &&
              state.thumbCache[h.ratingKey] === undefined) ||
            (h.type !== 'track' && !h.year && state.yearCache[h.ratingKey] === undefined)),
      )
      .map((h) => h.ratingKey);
    await fetchMissingDurations(keysToFetch, true);

    if (requestId !== historyRequestSeq) return;
    state.historyCached = rows;
    state.historyTotalCount = parseInt(data.MediaContainer.totalSize || rows.length, 10);
    state.historyCacheLoaded = true;
    console.log('[PlexBoard] History prefetch complete.');
  } catch (err) {
    // Non-fatal: tab will fall back to normal fetch on open
    console.warn('[PlexBoard] History prefetch failed silently:', err);
  }
}

/**
 * Fill the user filter from the server's account list, so every user can be
 * picked, not just those who appear on the pages loaded so far.
 * Option values are Plex account IDs, used for server-side filtering.
 */
function updateHistoryUserFilterOptions() {
  const dropdown = state.DOM.historyUserFilter;
  if (!dropdown) return;

  // Account '0' is an alias for the owner (account '1'); list each name once.
  // When plex.tv says who can use the server now, leave out everyone else.
  const current = state.currentAccountIds;
  const seenNames = new Set();
  const accounts = [];
  for (const [id, name] of Object.entries(state.accountsMap)) {
    if (id === '0' || !name || seenNames.has(name)) continue;
    if (current && !current.has(id)) continue;
    seenNames.add(name);
    accounts.push({ id, name });
  }
  accounts.sort((a, b) => a.name.localeCompare(b.name));

  const signature = accounts.map((a) => `${a.id}:${a.name}`).join('|');
  if (dropdown.dataset.signature === signature) return;
  dropdown.dataset.signature = signature;

  const currentValue = state.currentHistoryUserFilter;
  const optionsHtml = ['<option value="">All Users</option>'];
  for (const { id, name } of accounts) {
    optionsHtml.push(`<option value="${escapeHtml(id)}">${escapeHtml(name)}</option>`);
  }
  dropdown.innerHTML = optionsHtml.join('');
  dropdown.value = accounts.some((a) => a.id === currentValue) ? currentValue : '';
}

/**
 * Apply a user filter (a Plex account ID, or '' for everyone) and reload
 * page 1 from the server.
 * @param {string} accountId
 */
export function handleHistoryUserFilter(accountId) {
  state.currentHistoryUserFilter = accountId;
  state.historyPage = 1;
  fetchHistory();
}

/** Render the rows in `state.historyCached` and update the pager. */
function renderHistory() {
  const tbody = state.DOM.historyTableBody;
  const rows = state.historyCached;
  state.filteredHistory = rows;

  if (rows.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="${HISTORY_COLUMNS}" class="text-center text-muted p-40">
          No watch history records match the criteria.
        </td>
      </tr>
    `;
    state.DOM.btnPrevHistory.disabled = state.historyPage === 1;
    state.DOM.btnNextHistory.disabled = true;
    state.DOM.historyPagLabel.textContent = `Page ${state.historyPage}`;
    return;
  }

  tbody.innerHTML = rows
    .map((row) => {
      const thumbPath =
        row.type === 'track'
          ? row.parentThumb || row.thumb || row.grandparentThumb || state.thumbCache[row.ratingKey]
          : row.thumb || row.parentThumb || row.grandparentThumb || state.thumbCache[row.ratingKey];
      let transcodedThumb = '';
      if (thumbPath) {
        transcodedThumb = `${state.plexUrl}/photo/:/transcode?url=${encodeURIComponent(thumbPath)}&width=100&height=60&minSize=1&X-Plex-Token=${state.plexToken}`;
      }

      let mainTitle;
      let subTitle;
      if (row.type === 'episode') {
        mainTitle = row.grandparentTitle || 'TV Show';
        subTitle = `S${String(row.parentIndex || '').padStart(2, '0')} · E${String(row.index || '').padStart(2, '0')} - ${row.title || ''}`;
      } else if (row.type === 'track') {
        mainTitle = row.title || 'Track';
        subTitle = `${row.grandparentTitle || 'Artist'} - ${row.parentTitle || 'Album'}`;
      } else {
        mainTitle = row.title || 'Movie';
        const movieYear = row.year || state.yearCache[row.ratingKey];
        subTitle = movieYear ? `${movieYear} · Movie` : 'Movie';
      }

      const dateStr = formatRelativeTime(row.viewedAt);
      const durSec = getItemDuration(row);
      const hasRealDur =
        (row.duration && row.duration > 0) ||
        (row.ratingKey && typeof state.durationCache[row.ratingKey] === 'number');
      const durationStr = hasRealDur
        ? formatDuration(durSec, 'sec')
        : `~${formatDuration(durSec, 'sec')}`;
      const user = resolveAccountName(row);
      const deviceObj = state.devicesMap[row.deviceID];
      const device = deviceObj
        ? deviceObj.name || 'Unknown Player'
        : row.device || 'Unknown Player';

      return `
      <tr>
        <td>
          <div class="history-thumb-cell">
            ${
              transcodedThumb
                ? `<img src="${escapeHtml(transcodedThumb)}" class="history-thumb" alt="">`
                : `
              <div class="bg-surface-elevated w-full h-full flex-col items-center justify-center">🎬</div>
            `
            }
          </div>
        </td>
        <td>
          <div class="history-title-cell">
            <span class="history-title-main" title="${escapeHtml(mainTitle)}">${escapeHtml(mainTitle)}</span>
            <span class="history-title-sub" title="${escapeHtml(subTitle)}">${escapeHtml(subTitle)}</span>
          </div>
        </td>
        <td>${escapeHtml(user)}</td>
        <td class="stats-num">${escapeHtml(dateStr)}</td>
        <td class="stats-num">${escapeHtml(durationStr)}</td>
        <td title="${escapeHtml(device)}">${escapeHtml(device)}</td>
      </tr>
    `;
    })
    .join('');

  // The server applies the user filter, so its total covers the filtered set.
  state.DOM.historyPagLabel.textContent = `Page ${state.historyPage}`;
  state.DOM.btnPrevHistory.disabled = state.historyPage === 1;
  state.DOM.btnNextHistory.disabled = state.historyPage * HISTORY_LIMIT >= state.historyTotalCount;
}

export function changeHistoryPage(direction) {
  state.historyPage = Math.max(1, state.historyPage + direction);
  fetchHistory();
}

export function exportHistoryCSV() {
  const rows = state.historyCached;
  if (rows.length === 0) return;

  const headers = ['Title', 'Subtitle', 'User', 'Date Watched', 'Duration (min)', 'Device'];
  const csvLines = [headers.join(',')];

  rows.forEach((row) => {
    let mainTitle = row.title || '';
    let subTitle;
    if (row.type === 'episode') {
      mainTitle = row.grandparentTitle || 'TV Show';
      subTitle = `S${String(row.parentIndex || '').padStart(2, '0')}E${String(row.index || '').padStart(2, '0')} - ${row.title || ''}`;
    } else if (row.type === 'track') {
      subTitle = `${row.grandparentTitle || ''} - ${row.parentTitle || ''}`;
    } else {
      subTitle = row.year ? `Movie (${row.year})` : 'Movie';
    }

    const dateStr = row.viewedAt ? new Date(row.viewedAt * 1000).toLocaleString() : '';
    const durSec = getItemDuration(row);
    const durationMin = (durSec / 60).toFixed(1);
    const user = resolveAccountName(row);
    const deviceObj = state.devicesMap[row.deviceID];
    const device = deviceObj ? deviceObj.name || '' : row.device || '';

    // Quote every field; prefix values that a spreadsheet would run as a
    // formula (=, +, -, @) so a crafted title can't execute on open.
    const escape = (v) => {
      let s = String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return `"${s.replace(/"/g, '""')}"`;
    };
    csvLines.push([mainTitle, subTitle, user, dateStr, durationMin, device].map(escape).join(','));
  });

  const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `plexboard-history-${localDateKey(new Date())}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
