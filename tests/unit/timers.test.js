// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { state, DEFAULT_POLL_MS } from '../../src/js/state.js';
import { on } from '../../src/js/events.js';
import { startTimers, stopTimers } from '../../src/js/timers.js';

const C = 50.265;

describe('refresh ring and poll timer', () => {
  let polls;
  let ring;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'performance'] });
    ring = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    state.DOM.refreshCircle = ring;
    state.DOM.refreshCircleTrack = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
    state.connectionStatus = 'connected';
    state.pollingInterval = DEFAULT_POLL_MS;
    polls = 0;
  });

  afterEach(() => {
    stopTimers();
    vi.useRealTimers();
  });

  on('poll', () => polls++);

  const offset = () => parseFloat(ring.style.strokeDashoffset);

  it('polls once every 2 s, also while the socket is open', () => {
    startTimers();
    vi.advanceTimersByTime(1900);
    expect(polls).toBe(0);
    vi.advanceTimersByTime(100);
    expect(polls).toBe(1);
    vi.advanceTimersByTime(8000);
    expect(polls).toBe(5);
  });

  it('fills the ring during one poll and empties it during the next', () => {
    startTimers();
    vi.advanceTimersByTime(1000);
    expect(offset()).toBeCloseTo(C / 2, 1); // half full
    vi.advanceTimersByTime(900);
    expect(offset()).toBeCloseTo(C * 0.05, 1); // nearly full
    vi.advanceTimersByTime(1100);
    expect(offset()).toBeCloseTo(-C / 2, 1); // half emptied
  });

  it('starts from an empty ring when restarted (R, tab shown again)', () => {
    startTimers();
    vi.advanceTimersByTime(1500);
    startTimers();
    expect(offset()).toBeCloseTo(C, 1);
    vi.advanceTimersByTime(1900);
    expect(polls).toBe(0);
    vi.advanceTimersByTime(100);
    expect(polls).toBe(1);
  });
});
