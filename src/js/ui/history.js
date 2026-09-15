import { state, HISTORY_LIMIT } from '../state.js';
import { getPlexHeaders, fetchDevices, ensureAccountsMapLoaded, resolveAccountName, fetchMissingDurations, getItemDuration } from '../api.js';
import { formatRelativeTime, formatDuration } from '../utils.js';

export async function fetchHistory() {
  if (state.connectionStatus !== 'connected') return;

  const tbody = state.DOM.historyTableBody;

  // If the background prefetch already loaded data, render immediately from cache.
  if (state.historyCacheLoaded && state.historyPage === 1 && !state.currentHistoryUserFilter) {
    applyHistoryFiltersAndRender();
    return;
  }

  await fetchDevices();
  await ensureAccountsMapLoaded();
  
  tbody.innerHTML = Array(5).fill(0).map(() => `
    <tr>
      <td colspan="6"><div class="skeleton-pulse skeleton-row"></div></td>
    </tr>
  `).join('');

  try {
    const start = (state.historyPage - 1) * HISTORY_LIMIT;
    const res = await fetch(`${state.plexUrl}/status/sessions/history/all?sort=viewedAt:desc&X-Plex-Container-Start=${start}&X-Plex-Container-Size=${HISTORY_LIMIT}&X-Plex-Token=${state.plexToken}`, {
      headers: getPlexHeaders()
    });

    if (!res.ok) throw new Error('API_ERROR');
    const data = await res.json();

    state.historyCached = data.MediaContainer.Metadata || [];
    
    state.historyTotalCount = parseInt(data.MediaContainer.totalSize || state.historyCached.length);

    const keysToFetch = state.historyCached
      .filter(h => h.ratingKey && (
        state.durationCache[h.ratingKey] === undefined || 
        (!h.thumb && !h.parentThumb && !h.grandparentThumb && state.thumbCache[h.ratingKey] === undefined) ||
        (h.type !== 'track' && !h.year && state.yearCache[h.ratingKey] === undefined)
      ))
      .map(h => h.ratingKey);

    await fetchMissingDurations(keysToFetch, true);

    state.historyCached.forEach(h => {
      const name = resolveAccountName(h);
      state.historyUsersSet.add(name);
    });
    updateHistoryUserFilterOptions();

    applyHistoryFiltersAndRender();

  } catch (err) {
    console.error('Fetch watch history failed:', err);
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="text-center text-muted p-30">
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
    await fetchDevices();
    await ensureAccountsMapLoaded();

    const res = await fetch(`${state.plexUrl}/status/sessions/history/all?sort=viewedAt:desc&X-Plex-Container-Start=0&X-Plex-Container-Size=${HISTORY_LIMIT}&X-Plex-Token=${state.plexToken}`, {
      headers: getPlexHeaders()
    });

    if (!res.ok) return; // silently skip on error
    const data = await res.json();

    state.historyCached = data.MediaContainer.Metadata || [];
    state.historyTotalCount = parseInt(data.MediaContainer.totalSize || state.historyCached.length);
    state.historyPage = 1;

    const keysToFetch = state.historyCached
      .filter(h => h.ratingKey && (
        state.durationCache[h.ratingKey] === undefined ||
        (!h.thumb && !h.parentThumb && !h.grandparentThumb && state.thumbCache[h.ratingKey] === undefined) ||
        (h.type !== 'track' && !h.year && state.yearCache[h.ratingKey] === undefined)
      ))
      .map(h => h.ratingKey);

    await fetchMissingDurations(keysToFetch, true);

    state.historyCached.forEach(h => {
      const name = resolveAccountName(h);
      state.historyUsersSet.add(name);
    });
    updateHistoryUserFilterOptions();

    state.historyCacheLoaded = true;
    console.log('[PlexBoard] History prefetch complete.');
  } catch (err) {
    // Non-fatal: tab will fall back to normal fetch on open
    console.warn('[PlexBoard] History prefetch failed silently:', err);
  }
}

export function updateHistoryUserFilterOptions() {
  if (state.historyUsersSet.size === state.lastHistoryUserSetSize) return;
  state.lastHistoryUserSetSize = state.historyUsersSet.size;

  const dropdown = state.DOM.historyUserFilter;
  const currentValue = dropdown.value;
  
  const optionsHtml = ['<option value="">All Users</option>'];
  state.historyUsersSet.forEach(user => {
    optionsHtml.push(`<option value="${user}">${user}</option>`);
  });
  dropdown.innerHTML = optionsHtml.join('');

  if (state.historyUsersSet.has(currentValue)) {
    dropdown.value = currentValue;
  }
}

export function handleHistoryUserFilter(value) {
  state.currentHistoryUserFilter = value;
  state.historyPage = 1;
  applyHistoryFiltersAndRender();
}

export function applyHistoryFiltersAndRender() {
  const tbody = state.DOM.historyTableBody;

  if (state.currentHistoryUserFilter) {
    state.filteredHistory = state.historyCached.filter(h => resolveAccountName(h) === state.currentHistoryUserFilter);
  } else {
    state.filteredHistory = state.historyCached;
  }

  if (state.filteredHistory.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5" class="text-center text-muted p-40">
          No watch history records match the criteria.
        </td>
      </tr>
    `;
    state.DOM.btnPrevHistory.disabled = true;
    state.DOM.btnNextHistory.disabled = true;
    state.DOM.historyPagLabel.textContent = 'Page 1';
    return;
  }

  // The API already returns only HISTORY_LIMIT items for the requested page;
  // render filteredHistory as-is (it is already the correct page's data).
  tbody.innerHTML = state.filteredHistory.map(row => {
    const thumbPath = row.type === 'track'
      ? (row.parentThumb || row.thumb || row.grandparentThumb || state.thumbCache[row.ratingKey])
      : (row.thumb || row.parentThumb || row.grandparentThumb || state.thumbCache[row.ratingKey]);
    let transcodedThumb = '';
    if (thumbPath) {
      transcodedThumb = `${state.plexUrl}/photo/:/transcode?url=${encodeURIComponent(thumbPath)}&width=100&height=60&minSize=1&X-Plex-Token=${state.plexToken}`;
    }

    let mainTitle = '';
    let subTitle = '';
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
    const hasRealDur = (row.duration && row.duration > 0) || (row.ratingKey && typeof state.durationCache[row.ratingKey] === 'number');
    const durationStr = hasRealDur ? formatDuration(durSec, 'sec') : `~${formatDuration(durSec, 'sec')}`;
    const user = resolveAccountName(row);
    const deviceObj = state.devicesMap[row.deviceID];
    const device = deviceObj ? (deviceObj.name || 'Unknown Player') : (row.device || 'Unknown Player');

    return `
      <tr>
        <td>
          <div class="history-thumb-cell">
            ${transcodedThumb ? `<img src="${transcodedThumb}" class="history-thumb" alt="Cover">` : `
              <div class="bg-surface-elevated w-full h-full flex-col items-center justify-center">🎬</div>
            `}
          </div>
        </td>
        <td>
          <div class="history-title-cell">
            <span class="history-title-main" title="${mainTitle}">${mainTitle}</span>
            <span class="history-title-sub" title="${subTitle}">${subTitle}</span>
          </div>
        </td>
        <td>${user}</td>
        <td class="stats-num">${dateStr}</td>
        <td class="stats-num">${durationStr}</td>
        <td title="${device}">${device}</td>
      </tr>
    `;
  }).join('');

  state.DOM.historyPagLabel.textContent = `Page ${state.historyPage}`;
  state.DOM.btnPrevHistory.disabled = state.historyPage === 1;

  if (state.currentHistoryUserFilter) {
    // Client-side filter is applied over a single fetched batch; the server
    // total is unknown for the filtered subset — disable Next to avoid
    // navigating into an empty page.
    state.DOM.btnNextHistory.disabled = true;
  } else {
    const hasMore = (state.historyPage * HISTORY_LIMIT) < state.historyTotalCount;
    state.DOM.btnNextHistory.disabled = !hasMore;
  }
}

export function changeHistoryPage(direction) {
  state.historyPage += direction;

  // The in-memory cache only holds one page's batch. Navigating to any page
  // (including back to page 1 after being on page 2) must re-fetch from the
  // API — the cache would otherwise contain the previous page's stale data.
  state.historyCacheLoaded = false;

  fetchHistory();
}

export function exportHistoryCSV() {
  const rows = state.filteredHistory.length > 0 ? state.filteredHistory : state.historyCached;
  if (rows.length === 0) return;

  const headers = ['Title', 'Subtitle', 'User', 'Date Watched', 'Duration (min)', 'Device'];
  const csvLines = [headers.join(',')];

  rows.forEach(row => {
    let mainTitle = row.title || '';
    let subTitle = '';
    if (row.type === 'episode') {
      mainTitle = row.grandparentTitle || 'TV Show';
      subTitle = `S${String(row.parentIndex || '').padStart(2,'0')}E${String(row.index || '').padStart(2,'0')} - ${row.title || ''}`;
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
    const device = deviceObj ? (deviceObj.name || '') : (row.device || '');

    const escape = v => `"${String(v).replace(/"/g, '""')}"`;
    csvLines.push([mainTitle, subTitle, user, dateStr, durationMin, device].map(escape).join(','));
  });

  const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `plexboard-history-${new Date().toISOString().slice(0,10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

