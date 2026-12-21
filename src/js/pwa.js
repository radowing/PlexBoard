// ── PWA ───────────────────────────────────────────────────────────────────────
// Registers the Workbox service worker built by vite-plugin-pwa
// (vite.config.js). It precaches the app, so it opens offline and loads
// fast; a new version is downloaded in the background and the user is asked
// before the page switches to it.

import { registerSW } from 'virtual:pwa-register';
import { showUpdatePrompt } from './ui/updatePrompt.js';

/** The hand-written worker before Workbox kept its files in these caches. */
const OLD_CACHE_PREFIX = 'plexboard-cache-';

async function deleteOldCaches() {
  if (!('caches' in window)) return;
  try {
    for (const name of await caches.keys()) {
      if (name.startsWith(OLD_CACHE_PREFIX)) await caches.delete(name);
    }
  } catch (err) {
    console.warn('[PWA] Could not delete old caches:', err);
  }
}

export function initPwa() {
  deleteOldCaches();
  if (!('serviceWorker' in navigator)) return;

  const updateServiceWorker = registerSW({
    onNeedRefresh() {
      showUpdatePrompt(() => updateServiceWorker(true));
    },
    onRegisterError(err) {
      console.error('[PWA] Service worker registration failed:', err);
    },
  });
}
