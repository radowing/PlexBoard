// ── POSTERS ───────────────────────────────────────────────────────────────────

import { imageUrl } from '../../plex/http.js';
import { html } from './lit.js';

/** A poster by its path on the server, '' for none. One size, so that images are shared. */
export const posterUrl = (path) =>
  path ? imageUrl('/photo/:/transcode', { url: path, width: 300, height: 300, minSize: 1 }) : '';

/** A piece of film, where there is no poster. */
export const filmIcon = html`
  <svg
    viewBox="0 0 24 24"
    width="28"
    height="28"
    fill="none"
    stroke="currentColor"
    stroke-width="1.5"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"></rect>
    <line x1="7" y1="2" x2="7" y2="22"></line>
    <line x1="17" y1="2" x2="17" y2="22"></line>
    <line x1="2" y1="12" x2="22" y2="12"></line>
    <line x1="2" y1="7" x2="7" y2="7"></line>
    <line x1="2" y1="17" x2="7" y2="17"></line>
    <line x1="17" y1="17" x2="22" y2="17"></line>
    <line x1="17" y1="7" x2="22" y2="7"></line>
  </svg>
`;
