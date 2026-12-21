// ── SESSIONS UI MODULE ────────────────────────────────────────────────────────
// Renders active playback session cards and the Overview mini list, and moves
// the progress bars smoothly between API polls.

import { state } from '../state.js';
import { formatDuration, formatResolution } from '../utils.js';
import { getAvatarColor } from './core.js';
import { imageUrl } from '../http.js';
import { html, renderInto, repeat, styleMap, trusted } from './lit.js';

/** Sessions from the latest poll. */
let currentSessions = [];

/** Avatar URLs that failed to load; those users get their initial instead. */
const brokenAvatars = new Set();

// ── Helpers ───────────────────────────────────────────────────────────────────

/**
 * Resolve the display username for a session, preferring the accounts map
 * over the raw User.title (which may differ from the friendly name).
 * @param {object} session
 * @returns {string}
 */
function resolveSessionUsername(session) {
  if (session.User && session.User.id !== undefined) {
    return state.accountsMap[String(session.User.id)] || session.User.title;
  }
  return session.User ? session.User.title : 'Local';
}

const sessionKeyOf = (s) => s.sessionKey || s.ratingKey;

const STATE_ICONS = {
  PAUSED: `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`,
  BUFFERING: `<svg class="spinner" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10" stroke-dasharray="16 32"/></svg>`,
  PLAYING: `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><polygon points="6,3 20,12 6,21"/></svg>`,
};

const STATE_CLASSES = { PAUSED: 'is-paused', BUFFERING: 'is-buffering', PLAYING: 'is-playing' };

/** 'PLAYING' | 'PAUSED' | 'BUFFERING' */
function playerStateOf(stream) {
  const st = (stream.Player ? stream.Player.state : 'playing').toUpperCase();
  return STATE_ICONS[st] ? st : 'PLAYING';
}

const emptyMini = html`
  <div class="empty-state" style="padding: 20px 12px; gap: 8px; border-radius: var(--radius-md);">
    <svg
      viewBox="0 0 24 24"
      width="20"
      height="20"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <polygon points="5 3 19 12 5 21 5 3"></polygon>
    </svg>
    <span>No active streams</span>
  </div>
`;

const emptyGrid = html`
  <div class="empty-state sessions-empty-state">
    <div class="empty-state-icon">
      <svg
        viewBox="0 0 24 24"
        width="16"
        height="16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.75"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <polygon points="5 3 19 12 5 21 5 3"></polygon>
      </svg>
    </div>
    <p class="empty-state-title">No active streams</p>
  </div>
`;

const posterPlaceholder = html`
  <div class="session-thumb-placeholder">
    <svg
      viewBox="0 0 24 24"
      width="28"
      height="28"
      fill="none"
      stroke="currentColor"
      stroke-width="1.5"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      <rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"></rect>
      <line x1="7" y1="2" x2="7" y2="22"></line>
      <line x1="17" y1="2" x2="17" y2="22"></line>
      <line x1="2" y1="12" x2="22" y2="12"></line>
      <line x1="2" y1="7" x2="7" y2="7"></line>
      <line x1="2" y1="17" x2="7" y2="17"></line>
      <line x1="17" y1="17" x2="22" y2="17"></line>
      <line x1="17" y1="7" x2="22" y2="7"></line>
    </svg>
  </div>
`;

/** An avatar image goes on the broken list and the cards re-render with the initial. */
function onAvatarError(e) {
  brokenAvatars.add(e.target.getAttribute('src'));
  renderSessions();
}

/**
 * A user avatar: the image when there is one that loads, else the initial.
 * @param {string} name
 * @param {string} src
 * @param {object} [extraStyle] - CSS properties, e.g. { width: '24px' }
 */
function avatar(name, src, extraStyle = {}) {
  const initial = (name || '?').charAt(0);
  const style = styleMap({ 'background-color': getAvatarColor(name), ...extraStyle });
  return html`<div class="user-avatar" style=${style}>
    ${
      src && !brokenAvatars.has(src)
        ? html`<img src=${src} alt="" @error=${onAvatarError} />`
        : initial
    }
  </div>`;
}

/** Main and sub title for a session card. */
function titlesOf(stream) {
  if (stream.type === 'episode') {
    return [
      stream.grandparentTitle || 'TV Show',
      `S${String(stream.parentIndex || '').padStart(2, '0')} · E${String(stream.index || '').padStart(2, '0')} - ${stream.title || ''}`,
    ];
  }
  if (stream.type === 'track') {
    return [
      stream.title || 'Track',
      `${stream.grandparentTitle || 'Artist'} - ${stream.parentTitle || 'Album'}`,
    ];
  }
  return [stream.title || 'Movie', stream.year ? `Movie · ${stream.year}` : 'Movie'];
}

/** Playback position in ms: interpolated while playing, else as last reported. */
function liveOffset(stream) {
  const tracker = state.progressTrackers.get(sessionKeyOf(stream));
  if (!tracker) return stream.viewOffset || 0;
  if (tracker.paused) return tracker.startOffset;
  return Math.min(tracker.startOffset + (performance.now() - tracker.startTime), tracker.duration);
}

// ── Progress Interpolation ────────────────────────────────────────────────────

/**
 * Sync progress tracker anchors from fresh API data, then run a rAF loop that
 * re-renders the cards so progress bars move smoothly between polls.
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
    renderSessions();
    const anyRunning = [...state.progressTrackers.values()].some(
      (t) => !t.paused && t.duration > 0,
    );
    if (anyRunning) state.progressRafId = requestAnimationFrame(tick);
  }

  state.progressRafId = requestAnimationFrame(tick);
}

// ── Render ────────────────────────────────────────────────────────────────────

/**
 * Show the sessions from a poll in the Sessions grid and the Overview mini
 * list. lit-html only updates what changed, so images aren't re-requested.
 * @param {object[]} sessions
 */
export function renderActiveSessions(sessions) {
  currentSessions = sessions;
  state.DOM.sessionsCountBadge.textContent = `${sessions.length} Active`;
  renderInto(miniListTemplate(sessions), state.DOM.overviewMiniList);
  renderSessions();
}

/** Render the Sessions grid from the latest poll (also called every animation frame). */
function renderSessions() {
  renderInto(
    currentSessions.length === 0 ? emptyGrid : repeat(currentSessions, sessionKeyOf, sessionCard),
    state.DOM.sessionsGrid,
  );
}

/** One card in the Sessions grid. */
function sessionCard(stream) {
  const username = resolveSessionUsername(stream);
  const userThumb = stream.User ? stream.User.thumb : '';
  const playerDevice = stream.Player ? stream.Player.title : 'Unknown Player';
  const [mainTitle, subTitle] = titlesOf(stream);

  const duration = stream.duration || 0;
  const offset = liveOffset(stream);
  const pct = duration > 0 ? Math.min(100, (offset / duration) * 100) : 0;

  const playerState = playerStateOf(stream);

  let thumbPath;
  if (stream.type === 'episode') {
    thumbPath = stream.grandparentThumb || stream.parentThumb || stream.thumb;
  } else if (stream.type === 'track') {
    thumbPath = stream.parentThumb || stream.grandparentThumb || stream.thumb;
  } else {
    thumbPath = stream.thumb || stream.parentThumb;
  }
  const poster = thumbPath
    ? imageUrl('/photo/:/transcode', { url: thumbPath, width: 300, height: 300, minSize: 1 })
    : '';
  // Avatars go through the Plex photo proxy so they load with authentication.
  const avatarSrc = userThumb
    ? imageUrl('/photo/:/transcode', { url: userThumb, width: 64, height: 64, minSize: 1 })
    : '';

  const bwMbps = stream.Session ? (parseInt(stream.Session.bandwidth, 10) / 1000).toFixed(1) : '0';

  return html`
    <div class="session-card">
      <div class="session-thumb-col">
        ${
          poster
            ? html`<img src=${poster} class="session-media-thumb" alt=${mainTitle} />`
            : posterPlaceholder
        }
      </div>

      <div class="session-content">
        <div class="session-header">
          <div class="session-titles">
            <div class="session-main-title" title=${mainTitle}>${mainTitle}</div>
            <div class="session-sub-title" title=${subTitle}>${subTitle}</div>
          </div>
        </div>

        <div class="session-meta-badges">
          ${_buildMediaTags(stream).map((tag) => html`<span class="badge badge-info">${tag}</span>`)}
        </div>

        <div class="session-progress-group">
          <div class="session-progress-row">
            <span class="session-play-icon ${STATE_CLASSES[playerState]}" data-state=${playerState}>
              ${trusted(STATE_ICONS[playerState])}
            </span>
            <div class="session-progress-bar-container">
              <div
                class="session-progress-bar"
                style=${styleMap({ width: `${pct.toFixed(2)}%` })}
              ></div>
            </div>
          </div>
          <div class="session-progress-info">
            <span class="session-progress-text"
              >${formatDuration(offset, 'ms')} / ${formatDuration(duration, 'ms')}</span
            >
            <span class="session-progress-pct">${Math.round(pct)}%</span>
          </div>
        </div>

        <div class="session-footer">
          <div class="session-user">
            ${avatar(username, avatarSrc)}
            <span class="session-username" title=${username}>${username}</span>
            <span class="session-sep">·</span>
            <span class="session-device" title=${playerDevice}>${playerDevice}</span>
          </div>
          <span class="session-bw">${bwMbps} Mbps</span>
        </div>
      </div>
    </div>
  `;
}

/** The compact list in the Overview card: up to three sessions. */
function miniListTemplate(sessions) {
  if (sessions.length === 0) return emptyMini;
  return repeat(sessions.slice(0, 3), sessionKeyOf, (session) => {
    const user = resolveSessionUsername(session);
    const userThumb = session.User ? session.User.thumb : '';
    const device = session.Player ? session.Player.title : 'Unknown Device';
    const titleStr =
      session.type === 'episode'
        ? `${session.grandparentTitle} - S${String(session.parentIndex || '').padStart(2, '0')}E${String(session.index || '').padStart(2, '0')}`
        : session.title;

    return html`
      <div class="mini-session-row">
        ${avatar(user, userThumb, { 'font-size': '11px', width: '24px', height: '24px' })}
        <div class="mini-session-info">
          <div class="mini-session-title" title=${titleStr}>${titleStr}</div>
          <div class="mini-session-subtitle">${user} • ${device}</div>
        </div>
      </div>
    `;
  });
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
