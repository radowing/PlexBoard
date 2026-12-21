const CACHE_NAME = 'plexboard-cache-v6'; // bump version to force cache refresh after updates
const ASSETS_TO_CACHE = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icons/icon-180.png',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-192-maskable.png',
  '/icons/icon-512-maskable.png',
];

// Pre-cache app shell and static local assets
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => {
        console.log('[Service Worker] Pre-caching app shell assets');
        return cache.addAll(ASSETS_TO_CACHE);
      })
      .then(() => self.skipWaiting()),
  );
});

// Clean up old caches on activation
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((cacheNames) => {
        return Promise.all(
          cacheNames.map((cacheName) => {
            if (cacheName !== CACHE_NAME) {
              console.log('[Service Worker] Removing old cache:', cacheName);
              return caches.delete(cacheName);
            }
          }),
        );
      })
      .then(() => self.clients.claim()),
  );
});

// Intercept and cache requests
self.addEventListener('fetch', (event) => {
  // Only handle GET requests
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // Caching policy:
  // - Local assets (same origin) -> cache
  // - CDN assets (Chart.js, Google Fonts) -> cache
  // - vercel.com intentionally excluded: the Geist font endpoint is CORS-restricted
  //   from cross-origin requests (e.g. localhost), causing fetch errors in the SW.
  //   On Vercel production the font is served from the same domain context.
  // - Dynamic API requests (plex.tv, custom server URLs) -> network only (do NOT cache)
  const isLocalAsset = url.origin === self.location.origin;
  const isCdnAsset =
    url.hostname === 'cdn.jsdelivr.net' ||
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com';

  // If it's not a local or known-safe CDN asset, pass straight to the network
  if (!isLocalAsset && !isCdnAsset) {
    return;
  }

  const isHtml = url.pathname === '/' || url.pathname.endsWith('/index.html');

  if (isLocalAsset && isHtml) {
    // Caching policy for HTML (Network-First):
    // Always fetch latest index.html from network when online. Fallback to cache when offline.
    event.respondWith(
      fetch(event.request)
        .then((networkResponse) => {
          if (networkResponse && networkResponse.status === 200) {
            caches.open(CACHE_NAME).then((cache) => {
              cache.put(event.request, networkResponse.clone());
            });
          }
          return networkResponse;
        })
        .catch(() => {
          return caches.match(event.request);
        }),
    );
  } else {
    // Caching policy for static/CDN assets (Stale-While-Revalidate):
    // Serve from cache immediately for speed, and update the cache in the background.
    event.respondWith(
      caches.open(CACHE_NAME).then((cache) => {
        return cache.match(event.request).then((cachedResponse) => {
          const fetchPromise = fetch(event.request)
            .then((networkResponse) => {
              if (networkResponse && networkResponse.status === 200) {
                cache.put(event.request, networkResponse.clone());
              }
              return networkResponse;
            })
            .catch((err) => {
              console.log('[Service Worker] Background fetch failed:', err);
              // Return a proper error response so the browser doesn't receive `undefined`
              return new Response('', { status: 503, statusText: 'Service Unavailable' });
            });

          if (cachedResponse) {
            // Trigger fetch in background to update cache for next time
            fetchPromise.catch(() => {});
            return cachedResponse;
          }
          return fetchPromise;
        });
      }),
    );
  }
});
