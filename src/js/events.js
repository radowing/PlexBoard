// ── EVENTS ────────────────────────────────────────────────────────────────────
// A tiny publish/subscribe bus. Lower-level modules (tab switching, theme,
// the poll timer, the API) announce what happened; main.js decides who reacts.
// This keeps imports one-way: nothing below main.js has to import a tab module.
//
// Events:
//   'tab'          (tabId)  - a tab was opened
//   'theme'        (theme)  - the theme changed ('light' | 'dark')
//   'poll'         ()       - time to refresh live data
//   'unauthorized' ()       - the server rejected the stored token
//   'signedOut'    ()       - the user signed out: drop what the tabs show
//   'pictures'     ()       - more profile pictures became known
//   'showUser'     (accountID) - open a user's page, or everyone's Stats for ''
//   'route'        () - a filter or time range changed: the address must follow
//   'connected'    () - signed in, or reconnected: open what the address says
//   'sessions'     () - state.allSessions is new
//   'playbackStopped' () - a play ended: the history will have a new row soon
//   'newPlays'     () - the server's history has changed
//   'showHistory'  (filters) - open the History tab, narrowed down to these

/** @type {Map<string, Set<Function>>} */
const listeners = new Map();

/**
 * Call `fn` whenever `type` is emitted.
 * @param {string} type
 * @param {(detail: any) => void} fn
 * @returns {() => void} Removes the listener.
 */
export function on(type, fn) {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
  return () => listeners.get(type).delete(fn);
}

/**
 * Call every listener for `type`. A listener that throws doesn't stop the rest.
 * @param {string} type
 * @param {any} [detail]
 */
export function emit(type, detail) {
  for (const fn of listeners.get(type) || []) {
    try {
      fn(detail);
    } catch (err) {
      console.error(`Listener for "${type}" failed:`, err);
    }
  }
}
