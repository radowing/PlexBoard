// ── CONNECTION MODULE ─────────────────────────────────────────────────────────
// Handles Plex server discovery, connection testing, auto-connect on startup,
// and disconnect. Extracted from auth.js so OAuth-specific code and
// server-connection code live in separate, focused modules.

import { emit } from '../events.js';
import { state } from '../state.js';
import { plexRequest, PLEX_TV } from './http.js';
import {
  setFeedbackMessage,
  setVisible,
  forgetScrollPositions,
  switchTab,
} from '../ui/shared/core.js';
import { fetchLatestStats } from '../ui/overview/overview.js';
import { fetchLibraries } from '../ui/overview/libraries.js';
import { stopTimers } from '../timers.js';
import { showSetupModal, hideSetupModal } from '../ui/setupModal.js';

/** plex.tv's list of the user's servers and how to reach them. */
const RESOURCES_PATH = '/api/v2/resources?includeHttps=1&includeRelay=1';

// ── Internal DOM helpers ──────────────────────────────────────────────────────

/** Returns a cached reference to the setup feedback element. */
function getFeedbackEl() {
  return document.getElementById('setupFeedback');
}

/** Returns a cached reference to the auth progress section. */
function getProgressEl() {
  return document.getElementById('authProgress');
}

/** Shows the app shell and hides the setup modal. */
const showApp = hideSetupModal;

// ── Shared UI updates ─────────────────────────────────────────────────────────

/**
 * Update the top bar and status dot to reflect a successful connection.
 * @param {string} serverName
 * @param {string} serverVersion
 */
function applyConnectedUI(serverName, serverVersion) {
  document.getElementById('topBarServerName').textContent = serverName;
  document.getElementById('topBarServerVersion').textContent = `v${serverVersion}`;
  document.getElementById('statusDot').className = 'status-dot green';
  setVisible(document.getElementById('globalCorsWarning'), false);
}

// ── Server discovery & selection ──────────────────────────────────────────────

/**
 * Discover all Plex Media Servers on the authenticated account and either
 * auto-connect (single server) or present a picker (multiple servers).
 * Called after OAuth PIN is exchanged for a user token.
 *
 * @param {string} userToken - Plex user token obtained from the PIN exchange.
 */
export async function discoverAndSelectServer(userToken) {
  const feedback = getFeedbackEl();
  const progressDiv = getProgressEl();
  const statusText = document.getElementById('authStatusText');
  const serverSelectorSection = document.getElementById('serverSelectorSection');
  const serverSelect = document.getElementById('serverSelect');
  const btnPlexLogin = document.getElementById('btnPlexLogin');

  try {
    statusText.textContent = 'Discovering Plex Media Servers...';

    const resources = await plexRequest(`${PLEX_TV}${RESOURCES_PATH}`, { token: userToken });
    state.discoveredServers = resources.filter(
      (res) => res.provides && res.provides.split(',').includes('server'),
    );

    if (state.discoveredServers.length === 0) {
      setFeedbackMessage(
        feedback,
        'No Plex Media Servers found on your account. Verify your server is online.',
        'error',
      );
      setVisible(progressDiv, false);
      btnPlexLogin.disabled = false;
      return;
    }

    setVisible(progressDiv, false);

    if (state.discoveredServers.length === 1) {
      // Auto-connect to the only server.
      const singleServer = state.discoveredServers[0];
      statusText.textContent = `Connecting to ${singleServer.name}...`;
      setVisible(progressDiv, true);
      await attemptConnectToServer(singleServer);
    } else {
      // Populate the picker and let the user choose.
      serverSelect.replaceChildren();
      state.discoveredServers.forEach((srv, index) => {
        const opt = document.createElement('option');
        opt.value = index;
        opt.textContent =
          `${srv.name} (v${srv.productVersion || 'Unknown'})` + (srv.owned ? '' : ' (Shared)');
        serverSelect.appendChild(opt);
      });
      setVisible(serverSelectorSection, true);
    }
  } catch (err) {
    console.error('Error discovering servers:', err);
    setFeedbackMessage(
      feedback,
      'Failed to load servers. Check connection and try again.',
      'error',
    );
    setVisible(progressDiv, false);
    btnPlexLogin.disabled = false;
  }
}

/**
 * Connect to the server chosen by the user in the server selector dropdown.
 * Called from the "Connect Server" button inside the server picker section.
 */
export async function connectToChosenServer() {
  const serverSelect = document.getElementById('serverSelect');
  const selectedIndex = serverSelect.value;
  const server = state.discoveredServers[selectedIndex];

  const serverSelectorSection = document.getElementById('serverSelectorSection');
  setVisible(serverSelectorSection, false);

  const progressDiv = getProgressEl();
  const statusText = document.getElementById('authStatusText');
  setVisible(progressDiv, true);
  statusText.textContent = `Connecting to ${server.name}...`;

  await attemptConnectToServer(server);
}

/**
 * Attempt to connect to a given Plex server resource by testing all of its
 * network connections in parallel and using the first one that responds.
 *
 * @param {{ name: string, connections: Array, accessToken: string }} server
 */
async function attemptConnectToServer(server) {
  const feedback = getFeedbackEl();
  const progressDiv = getProgressEl();
  const serverSelectorSection = document.getElementById('serverSelectorSection');
  const btnPlexLogin = document.getElementById('btnPlexLogin');

  if (!server.connections || server.connections.length === 0) {
    setFeedbackMessage(
      feedback,
      `No network connections found for server "${server.name}".`,
      'error',
    );
    setVisible(progressDiv, false);
    if (state.discoveredServers.length > 1) setVisible(serverSelectorSection, true);
    else btnPlexLogin.disabled = false;
    return;
  }

  const serverToken = server.accessToken || localStorage.getItem('plexUserToken');

  try {
    const workingUrl = await testServerConnections(server.connections, serverToken);

    if (!workingUrl) throw new Error('All connections failed');

    const data = await plexRequest(`${workingUrl}/`, { token: serverToken });

    state.serverName = data.MediaContainer.friendlyName || data.MediaContainer.title || server.name;
    state.serverVersion = data.MediaContainer.version || '0.0.0';
    state.plexUrl = workingUrl;
    state.plexToken = serverToken;
    state.connectionStatus = 'connected';

    localStorage.setItem('plexUrl', workingUrl);
    localStorage.setItem('plexToken', serverToken);
    localStorage.setItem('plexServerId', server.clientIdentifier);
    localStorage.setItem('plexServerName', state.serverName);
    localStorage.setItem('plexServerVersion', state.serverVersion);

    applyConnectedUI(state.serverName, state.serverVersion);

    showApp();
    setVisible(progressDiv, false);
    setVisible(feedback, false);
    btnPlexLogin.disabled = false;

    fetchLatestStats();
    fetchLibraries();
    emit('connected');
  } catch (err) {
    console.error('Failed to connect:', err);
    setFeedbackMessage(
      feedback,
      `Could not reach "${server.name}". Check network or configure Allowed Origins in Plex Settings.`,
      'error',
    );
    setVisible(progressDiv, false);

    if (state.discoveredServers.length > 1) {
      setVisible(serverSelectorSection, true);
    } else {
      btnPlexLogin.disabled = false;
    }
  }
}

// ── Connection testing ────────────────────────────────────────────────────────

/**
 * Race all server connections in parallel and resolve with the URL of the
 * first one that replies with HTTP 200.
 *
 * @param {Array<{ uri: string }>} connections
 * @param {string} token
 * @returns {Promise<string|null>} Working URL, or null if all fail.
 */
async function testServerConnections(connections, token) {
  const controller = new AbortController();
  const TIMEOUT_MS = 4000;

  const promises = connections.map(async (conn) => {
    const url = conn.uri;
    await plexRequest(`${url}/`, {
      token,
      signal: controller.signal,
      timeoutMs: TIMEOUT_MS,
      retries: 0,
    });
    return url;
  });

  return new Promise((resolve) => {
    let rejectedCount = 0;
    let resolved = false;

    if (promises.length === 0) {
      resolve(null);
      return;
    }

    promises.forEach((p) => {
      p.then((val) => {
        if (!resolved) {
          resolved = true;
          controller.abort();
          resolve(val);
        }
      }).catch(() => {
        rejectedCount++;
        if (rejectedCount === promises.length && !resolved) {
          resolve(null);
        }
      });
    });

    // Hard deadline slightly beyond individual timeout to handle edge cases.
    setTimeout(() => {
      if (!resolved) {
        resolved = true;
        controller.abort();
        resolve(null);
      }
    }, TIMEOUT_MS + 200);
  });
}

// ── Auto-connect on startup ───────────────────────────────────────────────────

/**
 * Attempt a direct connection using the URL and token stored in localStorage.
 * On failure, tries to re-discover the server via plex.tv before giving up.
 *
 * @param {string}  url    - Stored Plex server URL.
 * @param {string}  token  - Stored Plex server token.
 * @param {boolean} silent - When true, suppresses feedback messages (used for
 *                           background re-validation after fast-boot).
 */
export async function autoConnect(url, token, silent = false) {
  const feedback = getFeedbackEl();

  if (!silent) {
    setFeedbackMessage(feedback, 'Auto-connecting to server...', 'success');
    const splashSub = document.getElementById('splashSubtitle');
    if (splashSub) splashSub.textContent = 'Connecting to server...';
  }

  try {
    const data = await plexRequest(`${url}/`, { token, timeoutMs: 6000, retries: 0 });
    state.plexUrl = url;
    state.plexToken = token;
    state.serverName =
      data.MediaContainer.friendlyName || data.MediaContainer.title || 'Plex Server';
    state.serverVersion = data.MediaContainer.version || '0.0.0';
    state.connectionStatus = 'connected';

    applyConnectedUI(state.serverName, state.serverVersion);

    localStorage.setItem('plexServerName', state.serverName);
    localStorage.setItem('plexServerVersion', state.serverVersion);

    if (!silent) {
      showApp();
      setVisible(feedback, false);
      fetchLatestStats();
      fetchLibraries();
      emit('connected');
    }
  } catch (err) {
    console.warn('Direct connection failed. Attempting recovery via plex.tv...', err);

    const userToken = localStorage.getItem('plexUserToken');
    const serverId = localStorage.getItem('plexServerId');

    if (userToken && serverId) {
      setFeedbackMessage(feedback, 'Reconnecting to Plex Server...', 'success');
      const splashSub = document.getElementById('splashSubtitle');
      if (splashSub) splashSub.textContent = 'Reconnecting to Plex Server...';

      try {
        const resources = await plexRequest(`${PLEX_TV}${RESOURCES_PATH}`, { token: userToken });
        const server = resources.find(
          (res) =>
            res.provides &&
            res.provides.split(',').includes('server') &&
            res.clientIdentifier === serverId,
        );
        const serverToken = server && (server.accessToken || userToken);
        const workingUrl = server && (await testServerConnections(server.connections, serverToken));

        if (workingUrl) {
          localStorage.setItem('plexUrl', workingUrl);
          localStorage.setItem('plexToken', serverToken);

          state.plexUrl = workingUrl;
          state.plexToken = serverToken;

          const data = await plexRequest(`${workingUrl}/`, { token: serverToken });
          state.serverName =
            data.MediaContainer.friendlyName || data.MediaContainer.title || server.name;
          state.serverVersion = data.MediaContainer.version || '0.0.0';
          state.connectionStatus = 'connected';

          applyConnectedUI(state.serverName, state.serverVersion);

          showApp();
          setVisible(feedback, false);
          fetchLatestStats();
          fetchLibraries();
          emit('connected');
          return;
        }
      } catch (recoveryErr) {
        console.error('Plex connection recovery failed:', recoveryErr);
      }
    }

    console.error('Auto connection failed completely:', err);
    setFeedbackMessage(feedback, 'Auto-connect failed. Verify credentials below.', 'error');

    // Fall back to the setup modal.
    showSetupModal();
  }
}

// ── Disconnect ────────────────────────────────────────────────────────────────

/**
 * Sign out: clear all stored credentials, reset application state,
 * stop timers, and return to the setup modal.
 */
export function disconnectServer() {
  localStorage.removeItem('plexUrl');
  localStorage.removeItem('plexToken');
  localStorage.removeItem('plexUserToken');
  localStorage.removeItem('plexServerId');

  state.plexUrl = '';
  state.plexToken = '';
  state.serverName = 'Offline';
  state.serverVersion = '0.0.0';
  state.connectionStatus = 'disconnected';
  state.accountsMap = {};
  state.accountThumbs = {};
  state.sourceMedia = {};
  state.accountsMapPromise = null;
  state.currentAccountIds = null;
  state.currentAccountIdsPromise = null;
  state.serverMachineIdPromise = null;
  emit('signedOut');

  document.getElementById('topBarServerName').textContent = '';
  document.getElementById('topBarServerVersion').textContent = '';
  document.getElementById('statusDot').className = 'status-dot red';

  stopTimers();

  if (state.plexPollInterval) {
    clearInterval(state.plexPollInterval);
    state.plexPollInterval = null;
  }
  if (state.authPopup && !state.authPopup.closed) {
    state.authPopup.close();
  }

  // Reset setup modal UI to the initial state.
  document.getElementById('btnPlexLogin').disabled = false;
  setVisible(document.getElementById('authProgress'), false);
  setVisible(document.getElementById('authManualLink'), false);
  setVisible(document.getElementById('serverSelectorSection'), false);
  setVisible(document.getElementById('plexAuthSection'), true);
  setVisible(document.getElementById('setupFeedback'), false);

  switchTab('overview');
  forgetScrollPositions();
  emit('route');

  showSetupModal();
}

/**
 * The server rejected the stored token. Forget it, otherwise every reload
 * would fast-boot with it and fail again, and ask the user to sign in.
 */
export function expireSession() {
  state.connectionStatus = 'disconnected';
  document.getElementById('statusDot').className = 'status-dot red';
  localStorage.removeItem('plexUrl');
  localStorage.removeItem('plexToken');
  showSetupModal();
  setFeedbackMessage(
    getFeedbackEl(),
    'Your Plex session has expired. Sign in again to continue.',
    'error',
  );
}
