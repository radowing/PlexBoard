// ── AUTH MODULE ───────────────────────────────────────────────────────────────
// Handles Plex OAuth PIN-based authentication flow.
// Server discovery, connection testing, and disconnect live in connection.js.

import { state } from './state.js';
import { setFeedbackMessage } from './ui/core.js';
import { stopTimers, startTimers } from './timers.js';
import { discoverAndSelectServer } from './connection.js';

// ── Modal visibility ──────────────────────────────────────────────────────────

/**
 * Show the setup/auth modal and stop all timers.
 * Also clears the fast-boot and auth-precheck classes so the splash loader
 * is hidden correctly.
 */
export function showSetupModal() {
  document.documentElement.classList.remove('auth-precheck');
  document.documentElement.classList.remove('fast-boot');
  document.getElementById('setupModal').classList.remove('hidden');
  document.getElementById('app').classList.add('hidden');
  stopTimers();
}

/**
 * Hide the setup/auth modal and show the main app shell.
 * Starts the polling timers once the app is visible.
 */
export function hideSetupModal() {
  document.getElementById('setupModal').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  startTimers();
}

// ── Client identifier ─────────────────────────────────────────────────────────

/**
 * Return a persistent UUID-like client identifier stored in localStorage.
 * A new one is generated using crypto.getRandomValues on first call.
 * @returns {string}
 */
export function getOrCreateClientIdentifier() {
  let clientId = localStorage.getItem('plexClientIdentifier');
  if (!clientId) {
    const array = new Uint8Array(16);
    window.crypto.getRandomValues(array);
    clientId = Array.from(array, byte => byte.toString(16).padStart(2, '0')).join('');
    localStorage.setItem('plexClientIdentifier', clientId);
  }
  return clientId;
}

// ── Plex OAuth PIN flow ───────────────────────────────────────────────────────

/**
 * Initiate the Plex OAuth PIN flow:
 *  1. Request a PIN from plex.tv.
 *  2. Open the Plex auth popup so the user can authorize PlexBoard.
 *  3. Poll plex.tv every 1.5 s until the PIN is exchanged for a token.
 *  4. On success, call discoverAndSelectServer to find the user's servers.
 */
export async function loginWithPlex() {
  const feedback    = document.getElementById('setupFeedback');
  const progressDiv = document.getElementById('authProgress');
  const statusText  = document.getElementById('authStatusText');
  const manualLink  = document.getElementById('authManualLink');
  const linkUrl     = document.getElementById('authLinkUrl');
  const btnPlexLogin = document.getElementById('btnPlexLogin');

  feedback.style.display    = 'none';
  progressDiv.style.display = 'flex';
  statusText.textContent    = 'Generating sign-in code...';
  manualLink.style.display  = 'none';
  btnPlexLogin.disabled     = true;

  const clientId = getOrCreateClientIdentifier();

  try {
    const response = await fetch('https://plex.tv/api/v2/pins', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'X-Plex-Client-Identifier': clientId,
        'X-Plex-Product': 'PlexBoard'
      },
      body: JSON.stringify({ strong: true })
    });

    if (!response.ok) throw new Error('Failed to generate PIN');

    const pinData = await response.json();
    state.currentPinId = pinData.id;
    const code = pinData.code;

    statusText.textContent = 'Authorize PlexBoard in the popup window.';

    const authUrl = `https://app.plex.tv/auth#?clientID=${clientId}&code=${code}&context%5Bdevice%5D%5Bproduct%5D=PlexBoard`;
    linkUrl.href = authUrl;
    manualLink.style.display = 'block';

    const width  = 600;
    const height = 700;
    const left   = (window.screen.width  - width)  / 2;
    const top    = (window.screen.height - height) / 2;
    state.authPopup = window.open(authUrl, 'PlexAuth', `width=${width},height=${height},top=${top},left=${left}`);

    if (!state.authPopup || state.authPopup.closed || typeof state.authPopup.closed === 'undefined') {
      statusText.textContent = 'Popup blocked. Please click the link below to authorize:';
    }

    if (state.plexPollInterval) clearInterval(state.plexPollInterval);

    // Poll until the user completes authorization.
    state.plexPollInterval = setInterval(async () => {
      try {
        const pollResponse = await fetch(`https://plex.tv/api/v2/pins/${state.currentPinId}`, {
          method: 'GET',
          headers: {
            'Accept': 'application/json',
            'X-Plex-Client-Identifier': clientId
          }
        });

        if (!pollResponse.ok) return;

        const pollData = await pollResponse.json();

        if (pollData.authToken) {
          clearInterval(state.plexPollInterval);
          state.plexPollInterval = null;

          if (state.authPopup && !state.authPopup.closed) {
            state.authPopup.close();
          }

          manualLink.style.display  = 'none';
          progressDiv.style.display = 'none';
          localStorage.setItem('plexUserToken', pollData.authToken);

          statusText.textContent    = 'Plex authorized! Finding servers...';
          progressDiv.style.display = 'flex';

          await discoverAndSelectServer(pollData.authToken);
        }
      } catch (pollErr) {
        console.error('Error polling PIN:', pollErr);
      }
    }, 1500);

  } catch (err) {
    console.error('Error starting Plex auth:', err);
    setFeedbackMessage(feedback, 'Failed to initiate Plex authentication. Try again or connect manually.', 'error');
    progressDiv.style.display = 'none';
    btnPlexLogin.disabled = false;
  }
}

