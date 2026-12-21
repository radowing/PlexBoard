// ── CONNECTION MODULE ─────────────────────────────────────────────────────────
// Handles Plex server discovery, connection testing, auto-connect on startup,
// and disconnect. Extracted from auth.js so OAuth-specific code and
// server-connection code live in separate, focused modules.

import { state } from './state.js';
import { getOrCreateClientIdentifier } from './clientId.js';
import { setFeedbackMessage, switchTab } from './ui/core.js';
import { fetchLatestStats } from './ui/overview.js';
import { fetchLibraries } from './ui/libraries.js';
import { stopTimers } from './timers.js';
import { showSetupModal, hideSetupModal } from './ui/setupModal.js';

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
  document.getElementById('globalCorsWarning').style.display = 'none';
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
  const clientId = getOrCreateClientIdentifier();
  const feedback = getFeedbackEl();
  const progressDiv = getProgressEl();
  const statusText = document.getElementById('authStatusText');
  const serverSelectorSection = document.getElementById('serverSelectorSection');
  const serverSelect = document.getElementById('serverSelect');
  const btnPlexLogin = document.getElementById('btnPlexLogin');

  try {
    statusText.textContent = 'Discovering Plex Media Servers...';

    const response = await fetch('https://plex.tv/api/v2/resources?includeHttps=1&includeRelay=1', {
      method: 'GET',
      headers: {
        Accept: 'application/json',
        'X-Plex-Client-Identifier': clientId,
        'X-Plex-Token': userToken,
      },
    });

    if (!response.ok) throw new Error('Failed to retrieve servers');

    const resources = await response.json();
    state.discoveredServers = resources.filter(
      (res) => res.provides && res.provides.split(',').includes('server'),
    );

    if (state.discoveredServers.length === 0) {
      setFeedbackMessage(
        feedback,
        'No Plex Media Servers found on your account. Verify your server is online.',
        'error',
      );
      progressDiv.style.display = 'none';
      btnPlexLogin.disabled = false;
      return;
    }

    progressDiv.style.display = 'none';

    if (state.discoveredServers.length === 1) {
      // Auto-connect to the only server.
      const singleServer = state.discoveredServers[0];
      statusText.textContent = `Connecting to ${singleServer.name}...`;
      progressDiv.style.display = 'flex';
      await attemptConnectToServer(singleServer);
    } else {
      // Populate the picker and let the user choose.
      serverSelect.innerHTML = '';
      state.discoveredServers.forEach((srv, index) => {
        const opt = document.createElement('option');
        opt.value = index;
        opt.textContent =
          `${srv.name} (v${srv.productVersion || 'Unknown'})` + (srv.owned ? '' : ' (Shared)');
        serverSelect.appendChild(opt);
      });
      serverSelectorSection.style.display = 'flex';
    }
  } catch (err) {
    console.error('Error discovering servers:', err);
    setFeedbackMessage(
      feedback,
      'Failed to load servers. Check connection and try again.',
      'error',
    );
    progressDiv.style.display = 'none';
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
  serverSelectorSection.style.display = 'none';

  const progressDiv = getProgressEl();
  const statusText = document.getElementById('authStatusText');
  progressDiv.style.display = 'flex';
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
    progressDiv.style.display = 'none';
    if (state.discoveredServers.length > 1) serverSelectorSection.style.display = 'flex';
    else btnPlexLogin.disabled = false;
    return;
  }

  const serverToken = server.accessToken || localStorage.getItem('plexUserToken');

  try {
    const workingUrl = await testServerConnections(server.connections, serverToken);

    if (!workingUrl) throw new Error('All connections failed');

    const testRes = await fetch(`${workingUrl}/?X-Plex-Token=${serverToken}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });

    if (!testRes.ok) throw new Error('Verification failed');
    const data = await testRes.json();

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
    progressDiv.style.display = 'none';
    feedback.style.display = 'none';
    btnPlexLogin.disabled = false;

    fetchLatestStats();
    fetchLibraries();
  } catch (err) {
    console.error('Failed to connect:', err);
    setFeedbackMessage(
      feedback,
      `Could not reach "${server.name}". Check network or configure Allowed Origins in Plex Settings.`,
      'error',
    );
    progressDiv.style.display = 'none';

    if (state.discoveredServers.length > 1) {
      serverSelectorSection.style.display = 'flex';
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
    const testUrl = `${url}/?X-Plex-Token=${token}`;

    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('Timeout')), TIMEOUT_MS),
    );

    const fetchPromise = (async () => {
      const res = await fetch(testUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (res.ok) return url;
      throw new Error('HTTP status error');
    })();

    return Promise.race([fetchPromise, timeoutPromise]);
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
    const autoConnectController = new AbortController();
    const autoConnectTimeout = setTimeout(() => autoConnectController.abort(), 6000);
    let testRes;
    try {
      testRes = await fetch(`${url}/?X-Plex-Token=${token}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: autoConnectController.signal,
      });
    } finally {
      clearTimeout(autoConnectTimeout);
    }

    if (!testRes.ok) throw new Error('API_ERROR');

    const data = await testRes.json();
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
      feedback.style.display = 'none';
      fetchLatestStats();
      fetchLibraries();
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
        const clientId = getOrCreateClientIdentifier();
        const response = await fetch(
          'https://plex.tv/api/v2/resources?includeHttps=1&includeRelay=1',
          {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              'X-Plex-Client-Identifier': clientId,
              'X-Plex-Token': userToken,
            },
          },
        );

        if (response.ok) {
          const resources = await response.json();
          const server = resources.find(
            (res) =>
              res.provides &&
              res.provides.split(',').includes('server') &&
              res.clientIdentifier === serverId,
          );

          if (server) {
            const serverToken = server.accessToken || userToken;
            const workingUrl = await testServerConnections(server.connections, serverToken);

            if (workingUrl) {
              localStorage.setItem('plexUrl', workingUrl);
              localStorage.setItem('plexToken', serverToken);

              state.plexUrl = workingUrl;
              state.plexToken = serverToken;

              const verificationRes = await fetch(`${workingUrl}/?X-Plex-Token=${serverToken}`, {
                method: 'GET',
                headers: { Accept: 'application/json' },
              });

              if (verificationRes.ok) {
                const data = await verificationRes.json();
                state.serverName =
                  data.MediaContainer.friendlyName || data.MediaContainer.title || server.name;
                state.serverVersion = data.MediaContainer.version || '0.0.0';
                state.connectionStatus = 'connected';

                applyConnectedUI(state.serverName, state.serverVersion);

                showApp();
                feedback.style.display = 'none';
                fetchLatestStats();
                fetchLibraries();
                return;
              }
            }
          }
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
  state.accountsMapPromise = null;
  state.currentAccountIds = null;
  state.currentAccountIdsPromise = null;
  state.lastRenderedSessionIds = null;
  state.historyCacheLoaded = false;
  state.historyPage = 1;
  state.currentHistoryUserFilter = '';
  document.getElementById('historyUserFilter').value = '';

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
  document.getElementById('authProgress').style.display = 'none';
  document.getElementById('authManualLink').style.display = 'none';
  document.getElementById('serverSelectorSection').style.display = 'none';
  document.getElementById('plexAuthSection').style.display = 'flex';
  document.getElementById('setupFeedback').style.display = 'none';
  document.getElementById('setupFeedback').textContent = '';

  switchTab('overview');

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
