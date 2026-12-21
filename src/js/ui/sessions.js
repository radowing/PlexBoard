// ── SESSIONS UI MODULE ────────────────────────────────────────────────────────
// Renders active playback session cards and manages the smooth progress
// bar interpolation between API polling cycles.

import { state } from '../state.js';
import { formatDuration, escapeHtml, formatResolution } from '../utils.js';
import { getAvatarColor } from './core.js';

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Resolve the display username for a session, preferring the accounts map
 * over the raw User.title (which may differ from the friendly name).
 * @param {object} session
 * @returns {string}
 */
export function resolveSessionUsername(session) {
  if (session.User && session.User.id !== undefined) {
    return state.accountsMap[String(session.User.id)] || session.User.title;
  }
  return session.User ? session.User.title : 'Local';
}

/**
 * Return the SVG icon markup for a given player state string.
 * @param {'PLAYING'|'PAUSED'|'BUFFERING'} playerState
 * @returns {string} SVG HTML string.
 */
function getStateIcon(playerState) {
  if (playerState === 'PAUSED') {
    return `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`;
  }
  if (playerState === 'BUFFERING') {
    return `<svg class="spinner" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10" stroke-dasharray="16 32"/></svg>`;
  }
  // Default: PLAYING
  return `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><polygon points="6,3 20,12 6,21"/></svg>`;
}

/**
 * Return the HTML for an empty-state element (no active streams).
 * @param {'sm'|'lg'} size
 *   'sm' = compact inline box (Overview sidebar mini-list)
 *   'lg' = card-sized box (Sessions tab grid)
 * @returns {string}
 */
function emptySessionsHTML(size = 'lg') {
  if (size === 'sm') {
    // Compact version for the Overview mini-list sidebar
    return `
      <div class="empty-state" style="padding: 20px 12px; gap: 8px; border-radius: var(--radius-md);">
        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <polygon points="5 3 19 12 5 21 5 3"></polygon>
        </svg>
        <span>No active streams</span>
      </div>
    `;
  }

  // Full version for the Sessions tab grid
  return `
    <div class="empty-state sessions-empty-state">
      <div class="empty-state-icon">
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <polygon points="5 3 19 12 5 21 5 3"></polygon>
        </svg>
      </div>
      <p class="empty-state-title">No active streams</p>
    </div>
  `;
}

/**
 * Build a user avatar: the image when there is one, else the initial.
 * A broken image is swapped for the initial by the delegated handler in
 * main.js (data-fallback), so no inline event handler is needed.
 * @param {string} name
 * @param {string} src
 * @param {string} [extraStyle]
 * @returns {string}
 */
function avatarHTML(name, src, extraStyle = '') {
  const initial = escapeHtml((name || '?').charAt(0));
  const inner = src ? `<img src="${escapeHtml(src)}" alt="" data-fallback="${initial}">` : initial;
  return `<div class="user-avatar" style="background-color: ${getAvatarColor(name)};${extraStyle}">${inner}</div>`;
}

/** Find the element for a session key, escaping the key for the selector. */
function sessionEl(selector, key) {
  return document.querySelector(`${selector}[data-session-key="${CSS.escape(String(key))}"]`);
}

// ── Progress Interpolation ────────────────────────────────────────────────────

/**
 * Sync progress tracker anchors from fresh API data, then run a rAF loop to
 * smoothly animate progress bars between polling cycles.
 *
 * Strategy:
 *  - If the session is new or state changed → reset the anchor.
 *  - If still playing and drift vs interpolation < 5 s → keep the anchor.
 *  - If still paused → silently sync the offset.
 *
 * @param {object[]} sessions - Array of session objects from the Plex API.
 */
export function startProgressInterpolation(sessions) {
  const now = performance.now();
  const activeKeys = new Set();

  for (const s of sessions) {
    const key = s.sessionKey || s.ratingKey;
    if (!key) continue;
    activeKeys.add(key);

    const paused = s.Player && s.Player.state === 'paused';
    const serverOffset = s.viewOffset || 0;
    const duration = s.duration || 0;
    const existing = state.progressTrackers.get(key);

    if (existing) {
      const pauseChanged = existing.paused !== paused;

      if (!pauseChanged && !paused) {
        // Still playing - check for drift before resetting the anchor.
        const elapsed = now - existing.startTime;
        const interpolated = Math.min(existing.startOffset + elapsed, existing.duration);
        const drift = Math.abs(serverOffset - interpolated);

        if (drift < 5000) {
          // Within 5 s - preserve anchor to avoid bar jitter; just refresh duration.
          state.progressTrackers.set(key, { ...existing, duration });
          continue;
        }
      }

      if (!pauseChanged && paused) {
        // Still paused - sync offset silently.
        state.progressTrackers.set(key, {
          startOffset: serverOffset,
          startTime: now,
          duration,
          paused,
        });
        continue;
      }
      // State changed or large drift → fall through to reset.
    }

    state.progressTrackers.set(key, {
      startOffset: serverOffset,
      startTime: now,
      duration,
      paused,
    });
  }

  // Remove trackers for sessions that ended.
  for (const k of state.progressTrackers.keys()) {
    if (!activeKeys.has(k)) state.progressTrackers.delete(k);
  }

  if (state.progressRafId) {
    cancelAnimationFrame(state.progressRafId);
    state.progressRafId = null;
  }
  if (state.progressTrackers.size === 0) return;

  function tick() {
    const t = performance.now();
    let anyRunning = false;

    for (const [key, tracker] of state.progressTrackers) {
      if (tracker.paused || tracker.duration === 0) continue;
      anyRunning = true;

      const elapsed = t - tracker.startTime;
      const liveOffset = Math.min(tracker.startOffset + elapsed, tracker.duration);
      const pct = Math.min(100, (liveOffset / tracker.duration) * 100);

      const barEl = sessionEl('.session-progress-bar', key);
      if (barEl) barEl.style.width = `${pct.toFixed(2)}%`;

      const currentStr = formatDuration(liveOffset, 'ms');
      const durationStr = formatDuration(tracker.duration, 'ms');

      const textEl = sessionEl('.session-progress-text', key);
      if (textEl) textEl.textContent = `${currentStr} / ${durationStr}`;

      const pctEl = sessionEl('.session-progress-pct', key);
      if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;
    }

    if (anyRunning) state.progressRafId = requestAnimationFrame(tick);
  }

  state.progressRafId = requestAnimationFrame(tick);
}

// ── Render ────────────────────────────────────────────────────────────────────

/**
 * Render (or update) the sessions grid and the mini sessions list in the
 * Overview tab sidebar card.
 *
 * When the session list hasn't changed, only the play/pause icons are patched
 * in-place to avoid expensive full DOM rebuilds on every polling tick.
 *
 * @param {object[]} sessions
 */
export function renderActiveSessions(sessions) {
  const grid = state.DOM.sessionsGrid;
  const badge = state.DOM.sessionsCountBadge;
  const miniList = state.DOM.overviewMiniList;

  const newSessionIds = sessions.map((s) => s.sessionKey || s.ratingKey).join(',');
  const sessionsChanged = newSessionIds !== state.lastRenderedSessionIds;
  state.lastRenderedSessionIds = newSessionIds;

  badge.textContent = `${sessions.length} Active`;

  // ── Optimised update path: only patch icons when sessions unchanged ────────
  if (!sessionsChanged) {
    for (const stream of sessions) {
      const key = stream.sessionKey || stream.ratingKey;
      const playerState = (stream.Player ? stream.Player.state : 'playing').toUpperCase();
      const dotClass =
        playerState === 'PLAYING'
          ? 'is-playing'
          : playerState === 'PAUSED'
            ? 'is-paused'
            : 'is-buffering';

      const iconEl = sessionEl('.session-play-icon', key);
      if (iconEl && iconEl.dataset.state !== playerState) {
        iconEl.dataset.state = playerState;
        iconEl.innerHTML = getStateIcon(playerState);
        iconEl.className = `session-play-icon ${dotClass}`;
      }
    }
    return;
  }

  // ── Full rebuild (session list changed) ───────────────────────────────────
  // The mini list only changes when the set of sessions does, so it is
  // rebuilt here rather than on every poll (which re-requested its images).
  renderMiniSessions(miniList, sessions);

  if (sessions.length === 0) {
    grid.innerHTML = emptySessionsHTML('lg');
    return;
  }

  grid.innerHTML = sessions
    .map((stream) => {
      const username = resolveSessionUsername(stream);
      const userThumb = stream.User ? stream.User.thumb : '';
      const playerDevice = stream.Player ? stream.Player.title : 'Unknown Player';

      const viewOffset = stream.viewOffset || 0;
      const duration = stream.duration || 0;
      const progressPct = duration > 0 ? Math.round((viewOffset / duration) * 100) : 0;
      const currentStr = formatDuration(viewOffset, 'ms');
      const durationStr = formatDuration(duration, 'ms');

      // ── Title strings ──
      let mainTitle;
      let subTitle;
      if (stream.type === 'episode') {
        mainTitle = stream.grandparentTitle || 'TV Show';
        subTitle = `S${String(stream.parentIndex || '').padStart(2, '0')} · E${String(stream.index || '').padStart(2, '0')} - ${stream.title || ''}`;
      } else if (stream.type === 'track') {
        mainTitle = stream.title || 'Track';
        subTitle = `${stream.grandparentTitle || 'Artist'} - ${stream.parentTitle || 'Album'}`;
      } else {
        mainTitle = stream.title || 'Movie';
        subTitle = stream.year ? `Movie · ${stream.year}` : 'Movie';
      }

      // ── Player state ──
      const playerState = (stream.Player ? stream.Player.state : 'playing').toUpperCase();
      const stateDotClass =
        playerState === 'PAUSED'
          ? 'is-paused'
          : playerState === 'BUFFERING'
            ? 'is-buffering'
            : 'is-playing';

      // ── Media info badges ──
      const mediaTags = _buildMediaTags(stream);
      const mediaTagsHtml = mediaTags
        .map((tag) => `<span class="badge badge-info">${escapeHtml(tag)}</span>`)
        .join('');

      // ── Thumbnails ──
      let thumbPath;
      if (stream.type === 'episode') {
        thumbPath = stream.grandparentThumb || stream.parentThumb || stream.thumb;
      } else if (stream.type === 'track') {
        thumbPath = stream.parentThumb || stream.grandparentThumb || stream.thumb;
      } else {
        thumbPath = stream.thumb || stream.parentThumb;
      }
      const transcodedThumb = thumbPath
        ? `${state.plexUrl}/photo/:/transcode?url=${encodeURIComponent(thumbPath)}&width=300&height=300&minSize=1&X-Plex-Token=${state.plexToken}`
        : '';

      // Route avatar through Plex photo proxy so it loads with authentication.
      const avatarSrc = userThumb
        ? `${state.plexUrl}/photo/:/transcode?url=${encodeURIComponent(userThumb)}&width=64&height=64&minSize=1&X-Plex-Token=${state.plexToken}`
        : '';

      const bwMbps = stream.Session
        ? (parseInt(stream.Session.bandwidth, 10) / 1000).toFixed(1)
        : '0';
      const sessionKey = stream.sessionKey || stream.ratingKey;

      return `
      <div class="session-card">

        <div class="session-thumb-col">
          ${
            transcodedThumb
              ? `<img src="${escapeHtml(transcodedThumb)}" class="session-media-thumb" alt="${escapeHtml(mainTitle)}">`
              : `<div class="session-thumb-placeholder">
                <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
                  <rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"></rect>
                  <line x1="7" y1="2" x2="7" y2="22"></line>
                  <line x1="17" y1="2" x2="17" y2="22"></line>
                  <line x1="2" y1="12" x2="22" y2="12"></line>
                  <line x1="2" y1="7" x2="7" y2="7"></line>
                  <line x1="2" y1="17" x2="7" y2="17"></line>
                  <line x1="17" y1="17" x2="22" y2="17"></line>
                  <line x1="17" y1="7" x2="22" y2="7"></line>
                </svg>
              </div>`
          }
        </div>

        <div class="session-content">

          <div class="session-header">
            <div class="session-titles">
              <div class="session-main-title" title="${escapeHtml(mainTitle)}">${escapeHtml(mainTitle)}</div>
              <div class="session-sub-title"  title="${escapeHtml(subTitle)}">${escapeHtml(subTitle)}</div>
            </div>
          </div>

          <div class="session-meta-badges">
            ${mediaTagsHtml}
          </div>

          <div class="session-progress-group">
            <div class="session-progress-row">
              <span class="session-play-icon ${stateDotClass}" data-session-key="${escapeHtml(sessionKey)}" data-state="${playerState}">${getStateIcon(playerState)}</span>
              <div class="session-progress-bar-container">
                <div class="session-progress-bar" data-session-key="${escapeHtml(sessionKey)}" style="width: ${progressPct}%"></div>
              </div>
            </div>
            <div class="session-progress-info">
              <span class="session-progress-text" data-session-key="${escapeHtml(sessionKey)}">${currentStr} / ${durationStr}</span>
              <span class="session-progress-pct"  data-session-key="${escapeHtml(sessionKey)}">${progressPct}%</span>
            </div>
          </div>

          <div class="session-footer">
            <div class="session-user">
              ${avatarHTML(username, avatarSrc)}
              <span class="session-username" title="${escapeHtml(username)}">${escapeHtml(username)}</span>
              <span class="session-sep">·</span>
              <span class="session-device"   title="${escapeHtml(playerDevice)}">${escapeHtml(playerDevice)}</span>
            </div>
            <span class="session-bw">${bwMbps} Mbps</span>
          </div>

        </div>
      </div>
    `;
    })
    .join('');
}

/**
 * Render the compact session list in the Overview sidebar card.
 * @param {HTMLElement} miniList
 * @param {object[]} sessions
 */
function renderMiniSessions(miniList, sessions) {
  if (sessions.length === 0) {
    miniList.innerHTML = emptySessionsHTML('sm');
    return;
  }
  miniList.innerHTML = sessions
    .slice(0, 3)
    .map((session) => {
      const user = resolveSessionUsername(session);
      const userThumb = session.User ? session.User.thumb : '';
      const device = session.Player ? session.Player.title : 'Unknown Device';
      const titleStr =
        session.type === 'episode'
          ? `${session.grandparentTitle} - S${String(session.parentIndex || '').padStart(2, '0')}E${String(session.index || '').padStart(2, '0')}`
          : session.title;

      return `
      <div class="mini-session-row">
        ${avatarHTML(user, userThumb, ' font-size: 11px; width: 24px; height: 24px;')}
        <div class="mini-session-info">
          <div class="mini-session-title" title="${escapeHtml(titleStr)}">${escapeHtml(titleStr)}</div>
          <div class="mini-session-subtitle">${escapeHtml(user)} • ${escapeHtml(device)}</div>
        </div>
      </div>
    `;
    })
    .join('');
}

// ── Private helpers ───────────────────────────────────────────────────────────

/**
 * Build the array of short badge strings (resolution, codec, audio) for a
 * session card. Handles both direct-play and transcode sessions.
 * @param {object} stream
 * @returns {string[]}
 */
function _buildMediaTags(stream) {
  const tags = [];
  const ts = stream.TranscodeSession;
  const media = stream.Media?.[0];

  if (ts) {
    const isVideoTranscode = ts.videoDecision === 'transcode';
    const isAudioTranscode = ts.audioDecision === 'transcode';

    if (isVideoTranscode || isAudioTranscode) {
      const fromCodec = media?.videoCodec?.toUpperCase() || '';
      const height = ts.height ? `${ts.height}p` : '';
      const audioTag = isAudioTranscode
        ? ts.audioCodec?.toUpperCase() || ''
        : media?.audioCodec?.toUpperCase() || '';
      if (height) tags.push(height);
      if (fromCodec) tags.push(fromCodec);
      if (audioTag) tags.push(audioTag);
    } else {
      // Direct stream - show native specs.
      const vCodec = media?.videoCodec?.toUpperCase() || '';
      const vRes = formatResolution(media?.videoResolution);
      const aCodec = media?.audioCodec?.toUpperCase() || '';
      if (vRes) tags.push(vRes);
      if (vCodec) tags.push(vCodec);
      if (aCodec) tags.push(aCodec);
    }
  } else {
    const vCodec = media?.videoCodec?.toUpperCase() || '';
    const vRes = formatResolution(media?.videoResolution);
    const aCodec = media?.audioCodec?.toUpperCase() || '';
    if (vRes) tags.push(vRes);
    if (vCodec) tags.push(vCodec);
    if (aCodec) tags.push(aCodec);
  }

  return tags;
}
