// ── TIMERS MODULE ────────────────────────────────────────────────────────────
// Manages the polling refresh cycle and the SVG countdown ring animation.
// Each cycle emits 'poll'; main.js decides what to refresh. The ring fills
// during one cycle and empties during the next, and each poll adds one point
// to the bandwidth chart, so ring and chart keep the same beat.

import { state } from './state.js';
import { emit } from './events.js';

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

  // Time from the clock, not by counting ticks: interval ticks drift and
  // bunch up, and then the ring and the chart would slowly fall out of step.
  let cycleStart = performance.now();
  let currentCycle = 0;

  // Reset the ring to empty immediately, without animating back.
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
    const interval = state.pollingInterval;
    if (!(interval > 0)) return;

    let elapsed = performance.now() - cycleStart;
    if (elapsed >= interval) {
      // One poll per cycle, even if the tab was slow and several went by.
      const cycles = Math.floor(elapsed / interval);
      cycleStart += cycles * interval;
      elapsed -= cycles * interval;
      currentCycle += cycles;
      emit('poll');
    }

    // The dash keeps sliding the same way: one cycle fills the ring, the next
    // empties it. (An offset 2 circumferences on looks the same, so the
    // number can just keep growing; wrapping it would animate a jump.)
    const percent = elapsed / interval;
    const startOffset = RING_CIRCUMFERENCE - currentCycle * RING_CIRCUMFERENCE;
    if (state.DOM.refreshCircle) {
      state.DOM.refreshCircle.style.strokeDashoffset = startOffset - RING_CIRCUMFERENCE * percent;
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
}
