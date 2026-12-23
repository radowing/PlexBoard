// ── USER PAGE ─────────────────────────────────────────────────────────────────
// The Stats of one user. stats.js does the counting; this is what the page has
// besides: who it is, whether they are watching, and what they played last.

import { emit } from '../../events.js';
import { playTitles } from '../../data/historyFilters.js';
import { fetchPlaysPage } from '../../data/plays.js';
import { state } from '../../state.js';
import { formatRelativeTime } from '../../utils.js';
import { userAvatar } from '../shared/avatar.js';
import { setVisible } from '../shared/core.js';
import { html, nothing, renderInto } from '../shared/lit.js';
import { posterImage } from '../shared/savedPosters.js';
import { tip } from '../shared/tooltip.js';

const MOST_RECENT = 6;

/** Their newest play ever and how many there are, once known: { user, last, total }. */
let lifetime = null;
/** Their plays in the time range on screen, newest first. */
let recent = [];

const el = (id) => document.getElementById(id);
const nameOf = (user) => state.accountsMap[user] || `Account ${user}`;

/** The parts of the Stats that are different for one user. */
export function renderUserPage() {
  const user = state.statsUser;
  el('view-stats').classList.toggle('is-user', Boolean(user));
  setVisible(el('userHeader'), Boolean(user));
  if (!user) return;
  renderInto(headerTemplate(user), el('userHeader'));
}

/** Look up the user's newest play, which can be older than the time range. */
export async function fetchLifetime() {
  const user = state.statsUser;
  if (!user || lifetime?.user === user) return;
  try {
    const { records, total } = await fetchPlaysPage(0, 1, user);
    lifetime = { user, last: records[0]?.viewedAt, total };
    if (state.statsUser === user) renderUserPage();
  } catch (err) {
    console.warn("Could not look up the user's last play:", err);
  }
}

/** There is a new play, or another server. */
export function forgetLifetime() {
  lifetime = null;
}

function headerTemplate(user) {
  const name = nameOf(user);
  const watching = state.allSessions.filter(
    ({ User }) => User?.id !== undefined && String(User.id) === user,
  );
  let status = '';
  if (watching.length > 0) {
    const titles = watching.map((session) => playTitles(session).title).join(', ');
    status = html`<span class="status-dot green"></span> Watching ${titles}`;
  } else if (lifetime?.user === user) {
    const { last, total } = lifetime;
    status = last
      ? `Last play ${formatRelativeTime(last).replace(/^[JY]/, (c) => c.toLowerCase())}, ${total.toLocaleString()} ${total === 1 ? 'play' : 'plays'} in all`
      : 'No plays yet';
  }
  return html`
    ${userAvatar(name, state.accountThumbs[user])}
    <div class="user-header-text">
      <h2>${name}</h2>
      <p class="user-status">${status}</p>
    </div>
    <button type="button" class="btn-secondary" @click=${() => emit('showHistory', { user })}>
      All plays
    </button>
    <button type="button" class="btn-secondary" @click=${() => emit('showUser', '')}>
      Everyone
    </button>
  `;
}

/**
 * The user's newest plays, in the place where everyone's Stats rank the users.
 * @param {object[]} [plays] - Left out: the same ones again.
 */
export function renderRecentPlays(plays = recent) {
  recent = plays.slice(0, MOST_RECENT);
  if (!state.statsUser) return;
  renderInto(
    recent.length > 0
      ? recent.map(recentRow)
      : html`<li class="rank-empty">No plays in this period</li>`,
    el('userRecent'),
  );
}

function recentRow(play) {
  const { title, subtitle } = playTitles(play, play.year || state.yearCache[play.ratingKey]);
  const when = formatRelativeTime(play.viewedAt);
  return html`
    <li
      class="recent-row"
      ${tip(() => ({
        title: subtitle,
        value: title,
        rows: [{ label: 'Watched', value: new Date(play.viewedAt * 1000).toLocaleString() }],
      }))}
    >
      <div class="play-poster">${posterImage(play, () => renderRecentPlays())}</div>
      <div class="play-title">
        <span class="play-title-main">${title}</span>
        <span class="play-title-sub">${subtitle || nothing}</span>
      </div>
      <span class="rank-detail">${when}</span>
    </li>
  `;
}
