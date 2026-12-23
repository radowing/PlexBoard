// ── TOOLTIP ───────────────────────────────────────────────────────────────────
// One tooltip for the whole page. An element gets one with tip(), in a template,
// or setTip(); what it says is worked out when it is about to show.

import { html, nothing, ref, renderInto, styleMap } from './lit.js';

/**
 * @typedef {object} TipContent
 * @property {string} [title] - What this is about, small, on top.
 * @property {string} [value] - The number that matters, large.
 * @property {string} [detail] - Next to the number.
 * @property {{ color?: string, label: string, value: string, share?: number }[]} [rows]
 *   `share` (0 to 1) draws a bar in the row's colour.
 * @property {string} [note] - A last line, small.
 */
/** @typedef {(event: Event) => TipContent|null} TipSource */

/** @type {WeakMap<Element, TipSource>} */
const sources = new WeakMap();

const GAP = 14; // between the pointer and the tooltip
const MARGIN = 8; // to the edge of the window

/** @type {HTMLElement|null} */
let box = null;
/**
 * What the tooltip belongs to and where that was, while it shows.
 * `event` is the pointer's that showed it.
 * @type {{ target: Element, top: number, byFocus: boolean, event?: PointerEvent }|null}
 */
let anchor = null;

/**
 * Give an element a tooltip.
 * @param {Element} element
 * @param {TipSource} source
 */
export const setTip = (element, source) => void sources.set(element, source);

/** The same from a template: html`<li ${tip(() => ({ title: 'Hi' }))}>`. */
export const tip = (source) => ref((element) => element && setTip(element, source));

/** Start listening. Called once, at startup. */
export function initTooltip() {
  box = document.createElement('div');
  box.id = 'tooltip';
  box.className = 'tooltip';
  box.setAttribute('role', 'tooltip');
  document.body.append(box);

  document.addEventListener('pointermove', onPointer);
  document.addEventListener('pointerdown', onPointer);
  document.addEventListener('pointercancel', hideTooltip);
  document.documentElement.addEventListener('pointerleave', (event) => {
    // Lifting a finger counts as leaving; a tapped tooltip stays until the next tap.
    if (event.pointerType !== 'touch') hideTooltip();
  });
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  document.addEventListener('focusin', onFocus);
  document.addEventListener('focusout', () => {
    // Not one from a pointer: a tap also takes the focus from what had it.
    if (anchor?.byFocus) hideTooltip();
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && hideTooltip());
}

/** Scrolling takes what the tooltip belongs to away from it. */
function onScroll() {
  if (anchor && anchor.target.getBoundingClientRect().top !== anchor.top) hideTooltip();
}

export function hideTooltip() {
  anchor = null;
  box?.classList.remove('is-visible');
}

/** The closest element around `node` that has a tooltip. */
function targetAt(node) {
  let element = node instanceof Element ? node : null;
  while (element && !sources.has(element)) element = element.parentElement;
  return element;
}

function onPointer(event) {
  const target = targetAt(event.target);
  // A tap on something that opens on a tap: no tooltip on the way out.
  const opens = event.pointerType === 'touch' && event.target.closest('button, a');
  const content = target && !opens ? sources.get(target)(event) : null;
  if (!content) return hideTooltip();
  show(target, content, event.clientX, event.clientY);
  anchor.event = event;
}

/** Say it again for what changed under a pointer that stayed where it is. */
export function refreshTooltip(element) {
  if (anchor?.target === element && anchor.event) onPointer(anchor.event);
}

/** Keyboard users get the tooltip of what they move to. */
function onFocus(event) {
  if (!event.target.matches(':focus-visible')) return;
  const target = targetAt(event.target);
  const content = target && sources.get(target)(event);
  if (!content) return;
  const { left, bottom } = target.getBoundingClientRect();
  show(target, content, left, bottom);
  anchor.byFocus = true;
}

function show(target, content, x, y) {
  anchor = { target, top: target.getBoundingClientRect().top, byFocus: false };
  renderInto(template(content), box);
  const { offsetWidth: width, offsetHeight: height } = box;
  // Right of the pointer and above it, or on the other side where that is outside.
  const left = x + GAP + width > window.innerWidth - MARGIN ? x - GAP - width : x + GAP;
  const top = y - GAP - height < MARGIN ? y + GAP : y - GAP - height;
  const clamp = (value, max) => Math.max(MARGIN, Math.min(value, max - MARGIN));
  box.style.left = `${clamp(left, window.innerWidth - width)}px`;
  box.style.top = `${clamp(top, window.innerHeight - height)}px`;
  box.classList.add('is-visible');
}

function template({ title, value, detail, rows = [], note }) {
  return html`
    ${title ? html`<div class="tooltip-title">${title}</div>` : nothing}
    ${
      value
        ? html`<div class="tooltip-value">
            ${value} ${detail ? html`<span class="tooltip-detail">${detail}</span>` : nothing}
          </div>`
        : nothing
    }
    ${
      rows.length > 0
        ? html`<div class="tooltip-rows">
            ${rows.map(
              (row) => html`
                <span class="tooltip-label">
                  ${
                    row.color
                      ? html`<span
                          class="legend-swatch"
                          style=${styleMap({ background: row.color })}
                        ></span>`
                      : nothing
                  }
                  ${row.label}
                </span>
                <span class="tooltip-row-value">${row.value}</span>
                ${
                  row.share === undefined
                    ? nothing
                    : html`<span class="tooltip-bar"
                        ><span
                          style=${styleMap({
                            width: `${row.share * 100}%`,
                            background: row.color || 'var(--accent)',
                          })}
                        ></span
                      ></span>`
                }
              `,
            )}
          </div>`
        : nothing
    }
    ${note ? html`<div class="tooltip-note">${note}</div>` : nothing}
  `;
}
