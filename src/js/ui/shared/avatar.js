// ── AVATARS ───────────────────────────────────────────────────────────────────
// A user's picture, or the first letter of their name on a colour of their own
// while it loads, when it can't be loaded, and when they have none.

import { imageUrl } from '../../plex/http.js';
import { getAvatarColor } from './core.js';
import { html, until } from './lit.js';

/** @type {Map<string, string|Promise<string>>} The address that works, '' for none. */
const found = new Map();

const loads = (src) =>
  new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(true);
    image.onerror = () => resolve(false);
    image.src = src;
  });

/** The first address that gives an image: right away if known, else a promise. */
function firstThatLoads(sources) {
  const key = sources.join(' ');
  if (!found.has(key)) {
    const search = (async () => {
      for (const src of sources) if (await loads(src)) return src;
      return '';
    })();
    found.set(key, search);
    search.then((src) => found.set(key, src));
  }
  return found.get(key);
}

/**
 * Where to get a picture: through the server's photo proxy, which works without
 * reaching plex.tv, then from where it is kept.
 */
function sourcesOf(thumb) {
  const proxied = imageUrl('/photo/:/transcode', { url: thumb, width: 64, height: 64, minSize: 1 });
  return [proxied, thumb.startsWith('https://') && thumb].filter(Boolean);
}

/**
 * @param {string} name
 * @param {string[]} [thumbs] - Addresses of the picture as Plex gives them, best first.
 */
export function userAvatar(name, thumbs = []) {
  const initial = (name || '?').charAt(0);
  const picture = (src) => (src ? html`<img src=${src} alt="" />` : initial);
  const source = thumbs.length > 0 ? firstThatLoads(thumbs.flatMap(sourcesOf)) : '';
  return html`<span
    class="user-avatar"
    aria-hidden="true"
    style=${`background-color: ${getAvatarColor(name)}`}
    >${source instanceof Promise ? until(source.then(picture), initial) : picture(source)}</span
  >`;
}
