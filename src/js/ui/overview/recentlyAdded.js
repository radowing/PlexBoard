// ── RECENTLY ADDED (OVERVIEW) ─────────────────────────────────────────────────
// The newest titles on the server, as posters. All of them are in the page; the
// style sheet shows as many as fill the rows it has room for.

import { state } from '../../state.js';
import { serverGet } from '../../plex/http.js';
import { groupAdditions } from '../../data/recentlyAdded.js';
import { TYPE_LABELS } from '../../data/statsAggregate.js';
import { formatRelativeTime } from '../../utils.js';
import { html, renderInto, repeat } from '../shared/lit.js';
import { filmIcon, posterUrl } from '../shared/poster.js';
import { tip } from '../shared/tooltip.js';

/** More than are shown, because the seasons of a show become one poster. */
const ASK_FOR = 50;
const MOST_SHOWN = 16;

/** Counts sign-outs, so an answer from the server before is not shown. */
let visit = 0;
let isShown = false;

const grid = () => document.getElementById('recentlyAdded');

export async function fetchRecentlyAdded() {
  if (state.connectionStatus !== 'connected') return;
  const current = visit;
  try {
    const data = await serverGet('/library/recentlyAdded', {
      'X-Plex-Container-Start': 0,
      'X-Plex-Container-Size': ASK_FOR,
    });
    if (current !== visit) return;
    const additions = groupAdditions(data.MediaContainer?.Metadata || []).slice(0, MOST_SHOWN);
    renderInto(
      additions.length > 0
        ? repeat(additions, ({ key }) => key, posterCard)
        : message('Nothing has been added yet'),
      grid(),
    );
    isShown = true;
  } catch (err) {
    console.error('Could not load the recently added titles:', err);
    // Posters from before are better than none.
    if (current === visit && !isShown) {
      renderInto(message('Could not load the recently added titles'), grid());
    }
  }
}

export function resetRecentlyAdded() {
  visit++;
  isShown = false;
  renderInto('', grid());
}

const message = (text) => html`<li class="overview-message">${text}</li>`;

function posterCard(addition) {
  const { title, subtitle, poster, isSquare, kind, library, addedAt } = addition;
  const src = posterUrl(poster);
  return html`
    <li
      class="poster-card"
      ${tip(() => ({
        title: TYPE_LABELS[kind],
        value: title,
        rows: [
          ...(subtitle ? [{ label: subtitle, value: '' }] : []),
          ...(library ? [{ label: 'Library', value: library }] : []),
          { label: 'Added', value: formatRelativeTime(addedAt) },
        ],
      }))}
    >
      <div class="poster-frame ${isSquare ? 'is-square' : ''}">
        ${src ? html`<img src=${src} alt="" loading="lazy" />` : filmIcon}
      </div>
      <div class="poster-title">${title}</div>
      <div class="poster-subtitle">${subtitle}</div>
    </li>
  `;
}
