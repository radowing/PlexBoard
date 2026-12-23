// ── PLAYBACK CLOCK ────────────────────────────────────────────────────────────
// Where a stream is right now. Players tell Plex their position only every few
// seconds, and /status/sessions repeats the last one until the next, so between
// two reports the position is worked out from the time that went by.
// Pure: no DOM, no network, no shared state.
//
// An old position is not news: only one that differs from the last is compared
// with the clock. Comparing every poll made the bar jump back and forth.

/**
 * How far the clock may be ahead of a new report without following it back. The
 * report is a little old when it gets here, and a bar that steps back looks
 * broken. Further ahead means that someone went back in the video.
 */
const LEAD_MS = 5000;

/**
 * @typedef {object} PlaybackClock
 * @property {string} item      - What plays: the next episode can keep the session.
 * @property {number} reported  - The last position Plex gave, ms.
 * @property {boolean} running  - False while paused or buffering.
 * @property {number} offset    - The position at `at`, ms.
 * @property {number} at        - A performance.now() time.
 * @property {number} duration  - 0 when unknown.
 */

/**
 * The position at a moment, in ms.
 * @param {PlaybackClock} clock
 * @param {number} now - performance.now()
 */
export function positionAt({ offset, at, running, duration }, now) {
  const position = running ? offset + (now - at) : offset;
  return duration > 0 ? Math.min(position, duration) : position;
}

/**
 * Bring a stream's clock up to date with a row of /status/sessions.
 * @param {PlaybackClock|undefined} clock - As it was; undefined for a new stream.
 * @param {object} session
 * @param {number} now - performance.now()
 * @returns {PlaybackClock}
 */
export function updateClock(clock, session, now) {
  const reported = Number(session.viewOffset) || 0;
  const next = {
    item: String(session.ratingKey),
    reported,
    running: !['paused', 'buffering'].includes(session.Player?.state),
    offset: reported,
    at: now,
    duration: Number(session.duration) || 0,
  };
  if (!clock || clock.item !== next.item) return next;

  const shown = positionAt(clock, now);
  const isNews = reported !== clock.reported;
  const lead = shown - reported;
  const isInStep = clock.running && next.running && lead >= 0 && lead < LEAD_MS;
  return isNews && !isInStep ? next : { ...next, offset: shown };
}
