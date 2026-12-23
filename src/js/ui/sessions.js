// ── SESSIONS UI MODULE ────────────────────────────────────────────────────────
// Renders active playback session cards and the Overview's list of streams, and moves
// the progress bars smoothly between API polls.

import { state } from '../state.js';
import { fetchSourceMedia } from '../api.js';
import { episodeCode, playTitles, posterOf } from '../historyFilters.js';
import {
  METHOD_LABELS,
  describeStream,
  formatBandwidth,
  formatClock,
  playbackMethod,
} from '../sessionInfo.js';
import { formatDuration } from '../utils.js';
import { userAvatar } from './avatar.js';
import {
  closeSessionDetails,
  openSessionDetails,
  shownSessionKey,
  updateSessionDetails,
} from './sessionDetails.js';
import { html, nothing, renderInto, repeat, styleMap, trusted } from './lit.js';
import { filmIcon, posterUrl } from './poster.js';
import { tip } from './tooltip.js';

/** Sessions from the latest poll. */
let currentSessions = [];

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

const emptyList = html`<p class="overview-message">Nobody is watching right now</p>`;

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

const posterPlaceholder = html`<div class="session-thumb-placeholder">${filmIcon}</div>`;

/** Where the profile picture of who is watching may be. */
const picturesOf = ({ User }) =>
  [User?.thumb, ...(state.accountThumbs[User?.id] || [])].filter(Boolean);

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
    // The other list catches up with the next poll.
    if (state.activeTab === 'overview') renderStreamList();
    else renderSessionCards();
    const anyRunning = [...state.progressTrackers.values()].some(
      (t) => !t.paused && t.duration > 0,
    );
    if (anyRunning) state.progressRafId = requestAnimationFrame(tick);
  }

  state.progressRafId = requestAnimationFrame(tick);
}

// ── Render ────────────────────────────────────────────────────────────────────

/**
 * Show the sessions from a poll in the Sessions grid, the open details and the
 * Overview's list. lit-html only updates what changed, so images aren't
 * re-requested.
 * @param {object[]} sessions
 */
export function renderActiveSessions(sessions) {
  currentSessions = sessions;
  for (const s of sessions) {
    if (playbackMethod(s) === 'transcode') fetchSourceMedia(s.ratingKey);
  }

  state.DOM.sessionsSummary.textContent = summaryOf(sessions);
  renderSessionCards();
  renderStreamList();

  const openKey = shownSessionKey();
  if (openKey !== null) {
    const session = sessions.find((s) => sessionKeyOf(s) === openKey);
    if (session) updateSessionDetails(detailsOf(session));
    else closeSessionDetails();
  }
}

/** '- 5 active, 1 transcoding, 44.3 Mbps' */
function summaryOf(sessions) {
  if (sessions.length === 0) return '';
  const transcoding = sessions.filter((s) => playbackMethod(s) === 'transcode').length;
  const kbps = sessions.reduce((sum, s) => sum + (Number(s.Session?.bandwidth) || 0), 0);
  const parts = [
    `${sessions.length} active`,
    transcoding > 0 && `${transcoding} transcoding`,
    formatBandwidth(kbps),
  ];
  return `- ${parts.filter(Boolean).join(', ')}`;
}

/** Render the Sessions grid from the latest poll (also called every animation frame). */
function renderSessionCards() {
  renderInto(
    currentSessions.length === 0 ? emptyGrid : repeat(currentSessions, sessionKeyOf, sessionCard),
    state.DOM.sessionsGrid,
  );
}

/** The same for the list in the Overview. */
function renderStreamList() {
  renderInto(
    currentSessions.length === 0 ? emptyList : repeat(currentSessions, sessionKeyOf, streamRow),
    state.DOM.overviewStreams,
  );
}

/** How the stream is delivered, compared with its file where that is known. */
function infoOf(stream) {
  const versions = state.sourceMedia[stream.ratingKey];
  const id = stream.Media?.[0]?.id;
  const source = versions?.find((media) => String(media.id) === String(id)) ?? versions?.[0];
  return describeStream(stream, source);
}

/** '49m / 2h 8m', and when it will end if it goes on like this. */
function progressOf(stream) {
  const offset = liveOffset(stream);
  const duration = stream.duration || 0;
  const isTrack = stream.type === 'track';
  const format = (ms) => (isTrack ? formatClock(ms) : formatDuration(ms, 'ms'));
  const isPaused = playerStateOf(stream) === 'PAUSED';

  let ending = '';
  if (isPaused) ending = 'Paused';
  else if (!isTrack && duration > offset) {
    const end = new Date(Date.now() + duration - offset);
    ending = `Ends ${end.toLocaleTimeString(undefined, { timeStyle: 'short' })}`;
  }
  return {
    position: `${format(offset)} / ${format(duration)}`,
    ending,
    pct: duration > 0 ? Math.min(100, (offset / duration) * 100) : 0,
  };
}

/** What the details dialog shows of a session. */
function detailsOf(stream) {
  const { position, ending } = progressOf(stream);
  const user = resolveSessionUsername(stream);
  return {
    key: sessionKeyOf(stream),
    stopId: stream.Session?.id,
    ...playTitles(stream),
    poster: posterUrl(posterOf(stream)),
    user,
    accountID: stream.User?.id === undefined ? '' : String(stream.User.id),
    avatar: userAvatar(user, picturesOf(stream)),
    progress: [position, ending.replace(/^./, (c) => c.toLowerCase())].filter(Boolean).join(', '),
    player: stream.Player,
    info: infoOf(stream),
  };
}

/** One card in the Sessions grid. Its title is a button that covers the card. */
function sessionCard(stream) {
  const username = resolveSessionUsername(stream);
  const playerDevice = stream.Player?.title || 'Unknown Player';
  const { title, subtitle } = playTitles(stream);
  const { position, ending, pct } = progressOf(stream);
  const info = infoOf(stream);
  const playerState = playerStateOf(stream);
  const poster = posterUrl(posterOf(stream));
  const network = { 'Local network': 'LAN', Remote: 'WAN' }[info.network];

  return html`
    <div class="session-cell">
      <div class="session-card">
        <div class="session-thumb-col">
          ${poster ? html`<img src=${poster} class="session-media-thumb" alt="" />` : posterPlaceholder}
        </div>

        <div class="session-content">
          <div class="session-titles">
            <button
              type="button"
              class="session-main-title"
              title=${title}
              aria-haspopup="dialog"
              @click=${() => openSessionDetails(detailsOf(stream))}
            >
              ${title}
            </button>
            <div class="session-sub-title" title=${subtitle}>${subtitle}</div>
          </div>

          <div class="session-delivery">
            <span class="play-method" data-method=${info.method}
              >${METHOD_LABELS[info.method]}</span
            >
            <span class="session-quality" title=${info.quality}>${info.quality}</span>
          </div>

          <div class="session-progress-group">
            <div class="session-progress-row">
              <span
                class="session-play-icon ${STATE_CLASSES[playerState]}"
                data-state=${playerState}
              >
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
              <span class="session-progress-text">${position}</span>
              <span class="session-ending">${ending}</span>
            </div>
          </div>

          <div class="session-footer">
            <div class="session-user">
              ${userAvatar(username, picturesOf(stream))}
              <span class="session-username" title=${username}>${username}</span>
              <span class="session-device" title=${playerDevice}>${playerDevice}</span>
            </div>
            <span class="session-bw"
              >${[network, formatBandwidth(info.kbps)].filter(Boolean).join(' · ')}</span
            >
          </div>
        </div>
      </div>
    </div>
  `;
}

/** One row in the Overview's list. Its title is a button that covers the row. */
function streamRow(stream) {
  const user = resolveSessionUsername(stream);
  const device = stream.Player?.title || 'Unknown Player';
  const { title, subtitle } = playTitles(stream);
  const code = stream.type === 'episode' ? episodeCode(stream) : '';
  const { position, ending, pct } = progressOf(stream);
  const method = playbackMethod(stream);

  return html`
    <div
      class="stream-row"
      ${tip(() => ({
        title: subtitle,
        value: title,
        rows: [
          { label: 'User', value: user },
          { label: 'Player', value: device },
          { label: 'Progress', value: position },
        ],
        note: 'Open the details',
      }))}
    >
      ${userAvatar(user, picturesOf(stream))}
      <button
        type="button"
        class="stream-title"
        aria-haspopup="dialog"
        @click=${() => openSessionDetails(detailsOf(stream))}
      >
        <span class="stream-name">${title}</span>
        ${code ? html`<span class="stream-code">${code}</span>` : nothing}
      </button>
      <span class="play-method" data-method=${method}>${METHOD_LABELS[method]}</span>
      <span class="stream-who">${user} · ${device}</span>
      <span class="stream-ending">${ending || position}</span>
      <span class="session-progress-bar-container"
        ><span
          class="session-progress-bar"
          style=${styleMap({ width: `${pct.toFixed(2)}%` })}
        ></span
      ></span>
    </div>
  `;
}
