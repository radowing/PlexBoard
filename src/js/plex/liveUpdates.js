// ── LIVE UPDATES ──────────────────────────────────────────────────────────────
// Plex pushes notifications over a websocket when playback starts, pauses,
// moves or stops. Each one triggers a refresh straight away instead of
// waiting for the next poll. The socket reconnects with backoff when it drops.
//
// Events emitted (see events.js):
//   'live'            (connected: boolean) - the socket opened or closed
//   'refresh'         ()                   - something changed: refresh sessions
//   'playbackStopped' ()                   - a play ended: history has a new row
//
// Browsers can't send headers on a WebSocket, so this is the one request
// besides <img> that carries the token in its URL.

import { state } from '../state.js';
import { emit } from '../events.js';

const REFRESH_DEBOUNCE_MS = 250;
const MAX_BACKOFF_MS = 30_000;

/** @type {WebSocket|null} */
let socket = null;
let isOpen = false;
let wanted = false;
let attempts = 0;
let reconnectTimer = null;
let refreshTimer = null;

/** ws(s)://server/:/websockets/notifications for the connected server. */
export function notificationsUrl(plexUrl, token) {
  const url = new URL('/:/websockets/notifications', plexUrl);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  url.searchParams.set('X-Plex-Token', token);
  return url.toString();
}

/**
 * What a notification message means for the page.
 * @param {string} data - The message text.
 * @returns {{ refresh: boolean, stopped: boolean }}
 */
export function readNotification(data) {
  let container;
  try {
    container = JSON.parse(data).NotificationContainer;
  } catch {
    return { refresh: false, stopped: false };
  }
  if (!container || container.type !== 'playing') return { refresh: false, stopped: false };
  const plays = container.PlaySessionStateNotification || [];
  return { refresh: true, stopped: plays.some((p) => p.state === 'stopped') };
}

function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(() => emit('refresh'), REFRESH_DEBOUNCE_MS);
}

function connect() {
  if (!wanted || socket || state.connectionStatus !== 'connected' || !state.plexUrl) return;
  if (state.demo) return; // nothing to listen to: the demo is polled
  if (typeof WebSocket === 'undefined') return;

  let ws;
  try {
    ws = new WebSocket(notificationsUrl(state.plexUrl, state.plexToken));
  } catch (err) {
    console.warn('[PlexBoard] Live updates unavailable:', err);
    return;
  }
  socket = ws;

  ws.onopen = () => {
    attempts = 0;
    isOpen = true;
    emit('live', true);
  };
  ws.onmessage = (e) => {
    const { refresh, stopped } = readNotification(e.data);
    if (stopped) emit('playbackStopped');
    if (refresh) scheduleRefresh();
  };
  ws.onclose = () => {
    if (socket !== ws) return;
    socket = null;
    if (isOpen) {
      isOpen = false;
      emit('live', false);
    }
    if (!wanted) return;
    const delay = Math.min(1000 * 2 ** attempts, MAX_BACKOFF_MS);
    attempts++;
    reconnectTimer = setTimeout(connect, delay);
  };
}

/** Open the socket (no-op when already open or not connected). */
export function startLiveUpdates() {
  wanted = true;
  connect();
}

/** Close the socket and stop reconnecting. */
export function stopLiveUpdates() {
  wanted = false;
  clearTimeout(reconnectTimer);
  clearTimeout(refreshTimer);
  attempts = 0;
  if (socket) {
    const ws = socket;
    socket = null;
    ws.onclose = null;
    ws.close();
  }
  if (isOpen) {
    isOpen = false;
    emit('live', false);
  }
}
