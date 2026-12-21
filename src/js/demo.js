// ── DEMO MODE ─────────────────────────────────────────────────────────────────
// Opening the app with ?demo (e.g. https://plexboard-app.vercel.app/?demo)
// shows it with made-up data, without a Plex account. The demo server
// (demo/demoServer.js) is loaded only then, and answers every request in the
// page: nothing goes to plex.tv or any server.
//
// The demo never reads or writes the stored sign-in, so someone who is signed
// in gets their own server back when they leave it.

/** Query parameter that turns the demo on. */
export const DEMO_PARAM = 'demo';

/**
 * Is the page opened for the demo?
 * @param {string} [search] - A location.search string; defaults to this page's.
 */
export function isDemoRequested(search = window.location.search) {
  return new URLSearchParams(search).has(DEMO_PARAM);
}

/**
 * Load the demo server.
 * @returns {Promise<{ url: string, fetch: (url: string) => Promise<Response>,
 *   imageUrl: (path: string, params?: object) => string,
 *   bandwidthAt: (timeMs: number) => { time: number, lanKbps: number, wanKbps: number } }>}
 */
export async function loadDemo() {
  const server = await import('./demo/demoServer.js');
  return {
    url: server.DEMO_URL,
    fetch: server.demoFetch,
    imageUrl: server.demoImageUrl,
    bandwidthAt: server.demoBandwidthAt,
  };
}

/** Leave the demo: reload without ?demo (back to sign-in, or to your server). */
export function exitDemo() {
  window.location.assign(window.location.pathname);
}
