import { describe, it, expect } from 'vitest';
import { positionAt, updateClock } from '../../../src/js/plex/playbackClock.js';

const session = (seconds, state = 'playing', more = {}) => ({
  ratingKey: '1',
  viewOffset: seconds * 1000,
  duration: 7_200_000,
  Player: { state },
  ...more,
});

/** Feed the clock `[time, session]` polls and give the position at `until`, in seconds. */
function positionAfter(polls, until) {
  let clock;
  for (const [time, row] of polls) clock = updateClock(clock, row, time * 1000);
  return positionAt(clock, until * 1000) / 1000;
}

describe('playback clock', () => {
  // Every kind of player, opened at any point between two of its reports.
  for (const every of [1, 5, 10, 20]) {
    it(`never steps back with a report every ${every} s, and is soon right`, () => {
      for (let opened = 0; opened < every; opened++) {
        let clock;
        let before = -1;
        for (let tenths = opened * 10; tenths < 1200; tenths++) {
          const time = tenths / 10; // also the true position
          if ((tenths - opened * 10) % 20 === 0) {
            const report = Math.floor(time / every) * every;
            clock = updateClock(clock, session(report), time * 1000);
          }
          const shown = positionAt(clock, time * 1000) / 1000;
          expect(shown).toBeGreaterThanOrEqual(before);
          before = shown;
          // From the next report on, no more behind than a poll takes.
          if (time > opened + every + 2) expect(Math.abs(shown - time)).toBeLessThanOrEqual(2);
        }
      }
    });
  }

  it('goes on while Plex repeats an old position', () => {
    expect(
      positionAfter(
        [0, 2, 4, 6, 8].map((t) => [t, session(100)]),
        9,
      ),
    ).toBe(109);
  });

  it('follows a seek, forwards and backwards', () => {
    expect(positionAfter([[0, session(100)], [2, session(900)]], 3)).toBe(901); // prettier-ignore
    expect(positionAfter([[0, session(100)], [2, session(40)]], 3)).toBe(41); // prettier-ignore
  });

  it('stands still while paused or buffering, where it was', () => {
    for (const state of ['paused', 'buffering']) {
      // No new position: it stops where the clock was, not at the old report.
      expect(positionAfter([[0, session(100)], [6, session(100, state)]], 60)).toBe(106); // prettier-ignore
      // A new one is exact.
      expect(positionAfter([[0, session(100)], [6, session(105, state)]], 60)).toBe(105); // prettier-ignore
    }
  });

  it('goes on from there after a pause', () => {
    const polls = [
      [0, session(100, 'paused')],
      [50, session(100)],
    ];
    expect(positionAfter(polls, 53)).toBe(103);
  });

  it('starts again for the next episode of the same session', () => {
    const polls = [
      [0, session(3)],
      [2, session(3, 'playing', { ratingKey: '2' })],
    ];
    expect(positionAfter(polls, 2)).toBe(3);
  });

  it('stops at the end, when the length is known', () => {
    expect(positionAfter([[0, session(7199)]], 60)).toBe(7200);
    expect(positionAfter([[0, session(10, 'playing', { duration: undefined })]], 5)).toBe(15);
  });
});
