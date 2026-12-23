// ── AUTH MODULE ───────────────────────────────────────────────────────────────
// Handles Plex OAuth PIN-based authentication flow.
// Server discovery, connection testing, and disconnect live in connection.js.

import { state } from '../state.js';
import { setFeedbackMessage, setVisible } from '../ui/shared/core.js';
import { discoverAndSelectServer } from './connection.js';
import { getOrCreateClientIdentifier } from './clientId.js';
import { plexRequest, PLEX_TV } from './http.js';

// ── Plex OAuth PIN flow ───────────────────────────────────────────────────────

/**
 * Initiate the Plex OAuth PIN flow:
 *  1. Request a PIN from plex.tv.
 *  2. Open the Plex auth popup so the user can authorize PlexBoard.
 *  3. Poll plex.tv every 1.5 s until the PIN is exchanged for a token.
 *  4. On success, call discoverAndSelectServer to find the user's servers.
 */
export async function loginWithPlex() {
  const feedback = document.getElementById('setupFeedback');
  const progressDiv = document.getElementById('authProgress');
  const statusText = document.getElementById('authStatusText');
  const manualLink = document.getElementById('authManualLink');
  const linkUrl = document.getElementById('authLinkUrl');
  const btnPlexLogin = document.getElementById('btnPlexLogin');

  setVisible(feedback, false);
  setVisible(progressDiv, true);
  statusText.textContent = 'Generating sign-in code...';
  setVisible(manualLink, false);
  btnPlexLogin.disabled = true;

  const clientId = getOrCreateClientIdentifier();

  try {
    const pinData = await plexRequest(`${PLEX_TV}/api/v2/pins`, {
      method: 'POST',
      body: { strong: true },
    });
    state.currentPinId = pinData.id;
    const code = pinData.code;

    statusText.textContent = 'Authorize PlexBoard in the popup window.';

    const authUrl = `https://app.plex.tv/auth#?clientID=${clientId}&code=${code}&context%5Bdevice%5D%5Bproduct%5D=PlexBoard`;
    linkUrl.href = authUrl;
    setVisible(manualLink, true);

    const width = 600;
    const height = 700;
    const left = (window.screen.width - width) / 2;
    const top = (window.screen.height - height) / 2;
    state.authPopup = window.open(
      authUrl,
      'PlexAuth',
      `width=${width},height=${height},top=${top},left=${left}`,
    );

    if (
      !state.authPopup ||
      state.authPopup.closed ||
      typeof state.authPopup.closed === 'undefined'
    ) {
      statusText.textContent = 'Popup blocked. Please click the link below to authorize:';
    }

    if (state.plexPollInterval) clearInterval(state.plexPollInterval);

    // Poll until the user completes authorization.
    state.plexPollInterval = setInterval(async () => {
      try {
        // No retries: the next tick (1.5 s) is the retry.
        const pollData = await plexRequest(
          `${PLEX_TV}/api/v2/pins/${encodeURIComponent(state.currentPinId)}`,
          { retries: 0 },
        );

        if (pollData.authToken) {
          clearInterval(state.plexPollInterval);
          state.plexPollInterval = null;

          if (state.authPopup && !state.authPopup.closed) {
            state.authPopup.close();
          }

          setVisible(manualLink, false);
          setVisible(progressDiv, false);
          localStorage.setItem('plexUserToken', pollData.authToken);

          statusText.textContent = 'Plex authorized! Finding servers...';
          setVisible(progressDiv, true);

          await discoverAndSelectServer(pollData.authToken);
        }
      } catch (pollErr) {
        console.error('Error polling PIN:', pollErr);
      }
    }, 1500);
  } catch (err) {
    console.error('Error starting Plex auth:', err);
    setFeedbackMessage(
      feedback,
      'Failed to initiate Plex authentication. Try again or connect manually.',
      'error',
    );
    setVisible(progressDiv, false);
    btnPlexLogin.disabled = false;
  }
}
