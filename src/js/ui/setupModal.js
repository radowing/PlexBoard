// ── SETUP MODAL ───────────────────────────────────────────────────────────────
// Switches between the sign-in screen and the app shell.

import { stopTimers, startTimers } from '../timers.js';
import { startLiveUpdates, stopLiveUpdates } from '../plex/liveUpdates.js';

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
  stopLiveUpdates();
}

/**
 * Hide the setup/auth modal and show the main app shell.
 * Starts the polling timers once the app is visible.
 */
export function hideSetupModal() {
  document.getElementById('setupModal').classList.add('hidden');
  document.getElementById('app').classList.remove('hidden');
  startTimers();
  startLiveUpdates();
}
