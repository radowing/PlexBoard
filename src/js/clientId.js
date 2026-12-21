// ── CLIENT IDENTIFIER ────────────────────────────────────────────────────────
// Plex identifies each app install by X-Plex-Client-Identifier. Every browser
// gets its own random ID, kept in localStorage, and every request to plex.tv
// or the server sends it, so Plex sees one consistent device per browser.

const STORAGE_KEY = 'plexClientIdentifier';

/**
 * Return this browser's persistent client identifier, creating it on first use.
 * @returns {string}
 */
export function getOrCreateClientIdentifier() {
  let clientId = localStorage.getItem(STORAGE_KEY);
  if (!clientId) {
    const array = new Uint8Array(16);
    window.crypto.getRandomValues(array);
    clientId = Array.from(array, (byte) => byte.toString(16).padStart(2, '0')).join('');
    localStorage.setItem(STORAGE_KEY, clientId);
  }
  return clientId;
}
