// ── TIMERS MODULE ────────────────────────────────────────────────────────────
// Manages the polling refresh cycle and the SVG countdown ring animation.
// Extracted from main.js to break the circular dependency between auth.js and
// main.js (auth.js previously had to import stopTimers from main.js while
// main.js imported from auth.js).

import { state } from './state.js';
import { fetchLatestStats } from './ui/overview.js';

/** Circumference of the refresh progress ring (r=8 → 2π×8 ≈ 50.265). */
const RING_CIRCUMFERENCE = 50.265;

/**
 * Start the polling timer and the SVG ring countdown animation.
 * Restarts any existing timers from scratch.
 * No-ops when the connection status is not 'connected'.
 */
export function startTimers() {
  stopTimers();
  if (state.connectionStatus !== 'connected') return;

  let progressMs = 0;
  let currentCycle = 0;

  // Reset the ring to full immediately and re-enable the transition.
  if (state.DOM.refreshCircle && state.DOM.refreshCircleTrack) {
    state.DOM.refreshCircle.style.transition = 'none';
    state.DOM.refreshCircle.style.strokeDashoffset = RING_CIRCUMFERENCE;
    state.DOM.refreshCircleTrack.setAttribute('stroke', 'var(--border)');
    state.DOM.refreshCircle.setAttribute('stroke', 'currentColor');
    // Force a reflow so the transition reset takes effect before re-enabling.
    void state.DOM.refreshCircle.getBoundingClientRect();
    state.DOM.refreshCircle.style.transition = 'stroke-dashoffset 0.1s linear';
  }

  state.counterTimer = setInterval(() => {
    progressMs += 100;

    if (state.pollingInterval > 0) {
      const percent = Math.min(progressMs / state.pollingInterval, 1);
      const startOffset = RING_CIRCUMFERENCE - currentCycle * RING_CIRCUMFERENCE;
      const offset = startOffset - RING_CIRCUMFERENCE * percent;

      if (state.DOM.refreshCircle) {
        state.DOM.refreshCircle.style.strokeDashoffset = offset;
      }

      if (progressMs >= state.pollingInterval) {
        progressMs = 0;
        currentCycle++;
        fetchLatestStats();
      }
    }
  }, 100);
}

/**
 * Stop all active polling and status timers.
 * Safe to call even if timers are not running.
 */
export function stopTimers() {
  if (state.counterTimer) {
    clearInterval(state.counterTimer);
    state.counterTimer = null;
  }
  if (state.statusPollTimer) {
    clearInterval(state.statusPollTimer);
    state.statusPollTimer = null;
  }
}

/**
 * Update the polling interval and restart timers immediately.
 * @param {string|number} value - New interval in milliseconds.
 */
export function handlePollingIntervalChange(value) {
  state.pollingInterval = parseInt(value, 10);
  if (state.connectionStatus === 'connected') {
    startTimers();
  }
}

