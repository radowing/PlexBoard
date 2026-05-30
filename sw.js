const CACHE_NAME = 'plexboard-cache-v2'; // bump version to force cache refresh after optimizations
const ASSETS_TO_CACHE = [
  './',
  './index.html',
  './manifest.json',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
  './icon-192-maskable.png',
  './icon-512-maskable.png'
];

// Pre-cache app shell and static local assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => {
        console.log('[Service Worker] Pre-caching app shell assets');
        return cache.addAll(ASSETS_TO_CACHE);
      })
      .then(() => self.skipWaiting())
  );
});

// Clean up old caches on activation
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((cacheNames) => {
      return Promise.all(
        cacheNames.map((cacheName) => {
          if (cacheName !== CACHE_NAME) {
            console.log('[Service Worker] Removing old cache:', cacheName);
            return caches.delete(cacheName);
          }
        })
      );
    }).then(() => self.clients.claim())
  );
});

// Intercept and cache requests
self.addEventListener('fetch', (event) => {
  // Only handle GET requests
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // Caching policy:
  // - Local assets (same origin) -> cache (Stale-While-Revalidate)
  // - CDN assets (Chart.js, fonts) -> cache (Stale-While-Revalidate)
  // - Dynamic API requests (plex.tv, custom server URLs) -> network only (do NOT cache)
  const isLocalAsset = url.origin === self.location.origin;
  const isCdnAsset = (
    url.hostname === 'cdn.jsdelivr.net' ||
    url.hostname === 'vercel.com' ||
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com'
  );

  // If it's a dynamic API call, pass it straight to the network
  if (!isLocalAsset && !isCdnAsset) {
    return;
  }

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.match(event.request).then((cachedResponse) => {
        const fetchPromise = fetch(event.request)
          .then((networkResponse) => {
            // If response is valid, save it in the already-open cache handle
            if (networkResponse && networkResponse.status === 200) {
              cache.put(event.request, networkResponse.clone());
            }
            return networkResponse;
          })
          .catch((err) => {
            console.log('[Service Worker] Fetch failed, serving from cache if available:', err);
          });

        return cachedResponse || fetchPromise;
      });
    })
  );
});
