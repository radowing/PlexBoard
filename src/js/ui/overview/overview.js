// ── OVERVIEW TAB MODULE ───────────────────────────────────────────────────────
// Fetches the live sessions, shows how many there are, and manages the
// connection error / retry UI. The other cards have modules of their own:
// today.js, bandwidth.js, recentlyAdded.js, libraries.js and, for the list of
// streams, sessions.js.

import { emit } from '../../events.js';
import { state } from '../../state.js';
import { ensureAccountsMapLoaded, rememberSessionLengths } from '../../plex/api.js';
import { serverGet, PlexHttpError } from '../../plex/http.js';
import { checkForNewPlays } from '../../data/plays.js';
import { METHOD_LABELS, playbackMethod } from '../../plex/sessionInfo.js';
import { localDateKey } from '../../utils.js';
import { addBandwidthPoint, resetBandwidth } from './bandwidth.js';
import { setVisible } from '../shared/core.js';
import { fetchRecentlyAdded, resetRecentlyAdded } from './recentlyAdded.js';
import { forgetPosterQueue, rememberPosters } from '../shared/savedPosters.js';
import { renderActiveSessions, startProgressInterpolation } from '../sessions/sessions.js';
import { fetchToday, initTodayTips, resetToday } from './today.js';
import { setTip } from '../shared/tooltip.js';

/** Give up on a /status/sessions request after this long, so polling can't stall. */
const SESSIONS_TIMEOUT_MS = 10000;

// ── New plays, today and recently added ───────────────────────────────────────
// These change slowly. Every poll asks whether they are due, so there is no
// timer of their own to stop with a hidden page or a sign-out.

const SLOW_REFRESH_MS = 5 * 60_000;
/** How often to ask for the newest play, whatever else happens. */
const PLAYS_CHECK_MS = 60_000;
/** Plex writes a play into its history a moment after the player stops. */
const PLAY_WRITTEN_MS = 3000;

let playsDueAt = 0;
let todayDueAt = 0;
let recentlyAddedDueAt = 0;
let shownDay = '';

function refreshSlowCards() {
  const now = Date.now();
  const day = localDateKey(new Date(now));
  if (now >= todayDueAt || day !== shownDay) {
    todayDueAt = now + SLOW_REFRESH_MS;
    shownDay = day;
    // This asks for the newest plays too. A check for a play that has just ended stays.
    if (now >= playsDueAt) playsDueAt = now + PLAYS_CHECK_MS;
    fetchToday();
  }
  if (now >= playsDueAt) {
    playsDueAt = now + PLAYS_CHECK_MS;
    // No answer, as on a phone that has just woken up: again soon.
    checkForNewPlays().then((answered) => answered || expectNewPlay());
  }
  if (now >= recentlyAddedDueAt) {
    recentlyAddedDueAt = now + SLOW_REFRESH_MS;
    fetchRecentlyAdded();
  }
}

/**
 * There may be a new play: look for it with the first poll after `delayMs`.
 * Without a delay, for a play that has just ended, it waits for Plex to write it.
 */
export function expectNewPlay(delayMs = PLAY_WRITTEN_MS) {
  playsDueAt = Math.min(playsDueAt, Date.now() + delayMs);
}

/** The history has changed: count today's plays again with the next poll. */
export function refreshToday() {
  todayDueAt = 0;
}

/** Empty the cards: the next sign-in may be to another server. */
export function resetOverview() {
  playsDueAt = 0;
  todayDueAt = 0;
  recentlyAddedDueAt = 0;
  forgetPosterQueue();
  resetToday();
  resetRecentlyAdded();
  resetBandwidth();
}

/** Explain the headline numbers. Called once, at startup. */
export function initOverviewTips() {
  initTodayTips();
  // Phones have no room for all of it.
  setTip(document.querySelector('.top-bar-server'), () => ({
    title: 'Plex Media Server',
    value: state.serverName,
    rows: [{ label: 'Version', value: state.serverVersion }],
  }));
  setTip(state.DOM.kpiActiveStreams.closest('.stats-kpi-card'), () => {
    const total = state.allSessions.length;
    if (total === 0) return null;
    const rows = Object.keys(METHOD_LABELS).map((method) => {
      const streams = state.allSessions.filter((s) => playbackMethod(s) === method).length;
      return { label: METHOD_LABELS[method], value: String(streams), share: streams / total };
    });
    return { title: 'How they are delivered', rows };
  });
}

// ── Live Stats Fetch ──────────────────────────────────────────────────────────

/**
 * Fetch the current playback sessions from Plex, update the stream count,
 * advance the bandwidth chart, and re-render session cards.
 *
 * The chart gets a new point only from the poll timer (`sample`), so it moves
 * in step with the refresh ring. Refreshes in between (a Plex notification)
 * update the sessions but leave the chart alone.
 *
 * Handles:
 *  - 401 Unauthorized → 'unauthorized' event: sign out, show the setup modal.
 *  - Other errors     → shows the CORS/connection warning banner.
 */
export async function fetchLatestStats({ sample = true } = {}) {
  if (state.connectionStatus !== 'connected') return;
  refreshSlowCards();
  // A poll that finds a request still running lets that request's answer be
  // its chart point (on time), instead of stacking up another request.
  if (sample) state.bandwidthSamplePending = true;
  if (state.sessionsFetchInFlight) return;
  state.sessionsFetchInFlight = true;

  try {
    await ensureAccountsMapLoaded();
    await fetchSessions();
  } finally {
    state.sessionsFetchInFlight = false;
  }
}

/** One title in one player: the next episode in the same player is another play. */
const playKey = ({ sessionKey, ratingKey }) => `${sessionKey}/${ratingKey}`;

/** The body of fetchLatestStats; split out so the in-flight flag always clears. */
async function fetchSessions() {
  try {
    // No retries: the next poll is the retry. A 401 signs the user out (main.js).
    const data = await serverGet('/status/sessions', null, {
      timeoutMs: SESSIONS_TIMEOUT_MS,
      retries: 0,
      expireOn401: true,
    });
    setVisible(state.DOM.globalCorsWarning, false);
    state.DOM.statusDot.className = 'status-dot green';

    const sessions = data.MediaContainer.Metadata || [];
    const activeCount = sessions.length;

    let transcodeCount = 0;
    let totalLanBw = 0;
    let totalWanBw = 0;

    for (const session of sessions) {
      const bw = session.Session ? parseInt(session.Session.bandwidth || 0, 10) : 0;
      const isLocal = session.Session && session.Session.location === 'lan';
      if (isLocal) totalLanBw += bw;
      else totalWanBw += bw;

      if (playbackMethod(session) === 'transcode') transcodeCount++;
    }

    // Only write to the DOM when the displayed value actually changes.
    if (state.DOM.kpiActiveStreams.textContent !== String(activeCount)) {
      state.DOM.kpiActiveStreams.textContent = activeCount;
      state.DOM.kpiActiveStreams.classList.toggle('accented', activeCount > 0);
    }
    const transcoding =
      activeCount === 0 ? 'nothing playing' : `${transcodeCount || 'none'} transcoding`;
    if (state.DOM.kpiTranscoding.textContent !== transcoding) {
      state.DOM.kpiTranscoding.textContent = transcoding;
    }

    if (state.bandwidthSamplePending) {
      state.bandwidthSamplePending = false;
      addBandwidthPoint(totalLanBw, totalWanBw);
    }

    // Plex says so too, but only while the app is open and its socket is up.
    const playing = new Set(sessions.map(playKey));
    if (state.allSessions.some((session) => !playing.has(playKey(session)))) {
      emit('playbackStopped');
    }

    state.allSessions = sessions;
    rememberSessionLengths(sessions);
    rememberPosters(sessions);
    startProgressInterpolation(sessions); // first: the cards show its positions
    renderActiveSessions(sessions);
    emit('sessions');
  } catch (err) {
    if (err instanceof PlexHttpError && err.status === 401) return;
    console.error('Fetch stats failed:', err);
    state.DOM.statusDot.className = 'status-dot red';
    setVisible(state.DOM.globalCorsWarning, true);
    startRetryCountdown();
  }
}

// ── Error Retry UI ────────────────────────────────────────────────────────────

/**
 * Start a countdown in the CORS warning banner showing when the next
 * auto-retry will fire. Only starts one timer at a time.
 */
function startRetryCountdown() {
  if (state.retryTimer) return;
  state.retryCountdown = state.pollingInterval > 0 ? Math.round(state.pollingInterval / 1000) : 30;
  updateRetryLabel();
  state.retryTimer = setInterval(() => {
    state.retryCountdown--;
    updateRetryLabel();
    if (state.retryCountdown <= 0) {
      clearInterval(state.retryTimer);
      state.retryTimer = null;
      state.DOM.retryCountdown.textContent = '';
    }
  }, 1000);
}

/** Refresh the retry countdown label in the DOM. */
function updateRetryLabel() {
  state.DOM.retryCountdown.textContent =
    state.retryCountdown > 0 ? `Auto-retry in ${state.retryCountdown}s` : '';
}

/** Manually trigger a reconnection attempt from the CORS warning banner. */
export function retryConnection() {
  if (state.retryTimer) {
    clearInterval(state.retryTimer);
    state.retryTimer = null;
  }
  state.DOM.retryCountdown.textContent = '';
  setVisible(state.DOM.globalCorsWarning, false);
  fetchLatestStats();
}
