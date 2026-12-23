// ── SESSION DETAILS ───────────────────────────────────────────────────────────
// The dialog behind a session card: what is sent to whom, and a way to stop it.
// sessions.js opens it and keeps it up to date with every poll.

import { emit } from '../../events.js';
import { serverGet, PlexHttpError } from '../../plex/http.js';
import { METHOD_LABELS, formatBandwidth } from '../../plex/sessionInfo.js';
import { html, nothing, renderInto } from '../shared/lit.js';
import { hideTooltip } from '../shared/tooltip.js';

/**
 * @typedef {object} SessionView
 * @property {string} key
 * @property {string} [stopId]   - What Plex needs to stop it.
 * @property {string} title
 * @property {string} subtitle
 * @property {string} poster     - Image URL, '' for none.
 * @property {string} user
 * @property {string} [accountID]
 * @property {any}    avatar     - A template.
 * @property {string} progress
 * @property {object} [player]   - Plex's Player.
 * @property {import('../../plex/sessionInfo.js').StreamInfo} info
 */

const METHOD_NOTES = {
  play: 'The file is sent as it is.',
  stream: 'Repackaged for the player without losing quality. Light work for the server.',
  transcode: 'Converted while it plays. This is what keeps a server busy.',
};

/** @type {SessionView|null} The session in the dialog, while it is open. */
let shown = null;

/** @type {'idle'|'asking'|'stopping'} How far stopping it has come. */
let stopStep = 'idle';
let stopError = '';

const dialog = () => document.getElementById('sessionDialog');

/** Which session the dialog shows, or null while it is closed. */
export const shownSessionKey = () => shown?.key ?? null;

/** Set up the dialog. Called once, at startup. */
export function initSessionDetails() {
  dialog().addEventListener('close', () => {
    shown = null;
  });
  // A click on the dialog itself, not on something in it, is on the backdrop.
  dialog().addEventListener('click', (e) => e.target === dialog() && closeSessionDetails());
}

/** @param {SessionView} view */
export function openSessionDetails(view) {
  stopStep = 'idle';
  stopError = '';
  updateSessionDetails(view);
  hideTooltip();
  dialog().showModal();
}

/** @param {SessionView} view */
export function updateSessionDetails(view) {
  shown = view;
  renderInto(template(view), dialog());
}

export function closeSessionDetails() {
  if (dialog().open) dialog().close();
}

function setStopStep(step, error = '') {
  stopStep = step;
  stopError = error;
  if (shown) updateSessionDetails(shown);
}

/** Ask Plex to stop the stream; the person watching sees the message. */
async function stopSession(event) {
  event.preventDefault();
  const { key, stopId } = shown;
  const reason = new FormData(event.target).get('reason').trim();
  setStopStep('stopping');
  try {
    await serverGet(
      '/status/sessions/terminate',
      { sessionId: stopId, reason },
      { retries: 0, responseType: 'none' },
    );
    // The dialog closes when the session leaves the list.
    emit('refresh');
  } catch (err) {
    console.error('Could not stop the session:', err);
    if (shown?.key !== key) return;
    const refused = err instanceof PlexHttpError && [401, 403].includes(err.status);
    setStopStep(
      'asking',
      refused
        ? 'Plex refused. Stopping a stream takes the owner of the server, with a Plex Pass.'
        : 'That did not work. Check the connection to the server and try again.',
    );
  }
}

const row = (label, value) =>
  value
    ? html`<dt>${label}</dt>
        <dd>${value}</dd>`
    : nothing;

function template(view) {
  const { title, subtitle, poster, user, avatar, progress, player = {}, info } = view;
  const showUser = () => {
    closeSessionDetails();
    emit('showUser', view.accountID);
  };
  const showHistory = () => {
    closeSessionDetails();
    emit('showHistory', { user: view.accountID });
  };
  return html`
    <div class="session-dialog-body">
      <header class="session-dialog-header">
        <div class="session-dialog-poster">
          ${poster ? html`<img src=${poster} alt="" />` : nothing}
        </div>
        <div class="session-dialog-titles">
          <h2 id="sessionDialogTitle">${title}</h2>
          <p class="text-muted">${subtitle}</p>
          <p class="session-dialog-user">
            ${avatar}
            ${
              view.accountID
                ? html`<button type="button" class="user-link" @click=${showUser}>${user}</button>`
                : user
            }
          </p>
        </div>
        <button type="button" class="dialog-close" aria-label="Close" @click=${closeSessionDetails}>
          <svg
            viewBox="0 0 24 24"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M18 6 6 18M6 6l12 12" />
          </svg>
        </button>
      </header>

      <p class="session-dialog-method">
        <strong class="play-method" data-method=${info.method}
          >${METHOD_LABELS[info.method]}</strong
        >
        ${METHOD_NOTES[info.method]}
      </p>

      <dl class="session-dialog-facts">
        ${row('Video', info.video)} ${row('Audio', info.audio)} ${row('Subtitles', info.subtitles)}
        ${row('Converted by', info.converter)} ${row('Progress', progress)}
        ${row('Player', player.title)}
        ${row('App', [player.product, player.version].filter(Boolean).join(' '))}
        ${row(
          'Connection',
          [info.network, formatBandwidth(info.kbps), player.relayed && 'through a Plex relay']
            .filter(Boolean)
            .join(', '),
        )}
      </dl>

      <footer class="session-dialog-actions">
        ${
          stopStep === 'idle'
            ? html`
                ${
                  view.accountID
                    ? html`<button type="button" class="btn-secondary" @click=${showHistory}>
                        Watch history
                      </button>`
                    : nothing
                }
                ${
                  view.stopId
                    ? html`<button
                        type="button"
                        class="btn-secondary btn-danger"
                        @click=${() => setStopStep('asking')}
                      >
                        Stop playback
                      </button>`
                    : nothing
                }
              `
            : stopForm(user)
        }
      </footer>
    </div>
  `;
}

function stopForm(user) {
  const isStopping = stopStep === 'stopping';
  return html`
    <form class="session-stop" @submit=${stopSession}>
      <label for="sessionStopReason">Message for ${user}</label>
      <input
        id="sessionStopReason"
        name="reason"
        class="search-input"
        maxlength="200"
        autocomplete="off"
        value="The server owner stopped this stream."
        ?readonly=${isStopping}
      />
      ${stopError ? html`<p class="text-error" role="alert">${stopError}</p>` : nothing}
      <div class="session-dialog-actions">
        <button type="button" class="btn-secondary" @click=${() => setStopStep('idle')}>
          Cancel
        </button>
        <button type="submit" class="btn-secondary btn-danger" ?disabled=${isStopping}>
          ${isStopping ? 'Stopping…' : 'Stop playback'}
        </button>
      </div>
    </form>
  `;
}
