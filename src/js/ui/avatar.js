// ── AVATARS ───────────────────────────────────────────────────────────────────
// A user's picture, or the first letter of their name on a colour of their own
// while it loads, when it can't be loaded, and when they have none.

import { imageUrl } from '../http.js';
import { getAvatarColor } from './core.js';
import { html, until } from './lit.js';

/** @type {Map<string, boolean|Promise<boolean>>} Whether an image loads, by URL. */
const loads = new Map();

/** Whether an image can be shown: the answer if it is known, else a promise. */
function canLoad(src) {
  if (!loads.has(src)) {
    const probe = new Promise((resolve) => {
      const image = new Image();
      image.onload = () => resolve(true);
      image.onerror = () => resolve(false);
      image.src = src;
    });
    loads.set(src, probe);
    probe.then((ok) => loads.set(src, ok));
  }
  return loads.get(src);
}

/**
 * @param {string} name
 * @param {string} [thumb] - The picture's address, as Plex gives it.
 */
export function userAvatar(name, thumb) {
  const initial = (name || '?').charAt(0);
  let content = initial;
  if (thumb) {
    // Through the server's photo proxy, so it loads with authentication.
    const src = imageUrl('/photo/:/transcode', { url: thumb, width: 64, height: 64, minSize: 1 });
    const picture = html`<img src=${src} alt="" />`;
    const known = src ? canLoad(src) : false;
    if (known === true) content = picture;
    else if (known)
      content = until(
        known.then((ok) => (ok ? picture : initial)),
        initial,
      );
  }
  return html`<span
    class="user-avatar"
    aria-hidden="true"
    style=${`background-color: ${getAvatarColor(name)}`}
    >${content}</span
  >`;
}
