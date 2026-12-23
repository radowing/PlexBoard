// ── LIT-HTML ──────────────────────────────────────────────────────────────────
// Rendering goes through lit-html: values in ${...} are escaped as text or set
// as attribute values, never parsed as HTML, and render() only touches the
// parts of the DOM whose values changed.
//
// Rule: once a container is rendered with renderInto(), only renderInto() may
// change its contents. Setting innerHTML or textContent on it, or on anything
// inside it, breaks lit's bookkeeping.

import { render } from 'lit-html';
import { unsafeHTML } from 'lit-html/directives/unsafe-html.js';

export { html, nothing } from 'lit-html';
export { ref } from 'lit-html/directives/ref.js';
export { repeat } from 'lit-html/directives/repeat.js';
export { styleMap } from 'lit-html/directives/style-map.js';
export { until } from 'lit-html/directives/until.js';

/**
 * Insert markup written in this codebase, such as the SVG icons in icons.js.
 * Never pass anything that contains data from Plex.
 * @param {string} markup
 */
export const trusted = (markup) => unsafeHTML(markup);

/** Containers lit-html has taken over. */
const owned = new WeakSet();

/**
 * Render a template into a container. The first time, whatever static
 * placeholder markup the container held in index.html is removed (lit-html's
 * own render() would leave it in place and add after it).
 * @param {unknown} value - A template result, string, `nothing`, ...
 * @param {HTMLElement} container
 */
export function renderInto(value, container) {
  if (!owned.has(container)) {
    container.replaceChildren();
    owned.add(container);
  }
  render(value, container);
}
