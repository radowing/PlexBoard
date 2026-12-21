import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

// The security headers Vercel sends (vercel.json), so `vite preview` and the
// e2e tests run under the same Content-Security-Policy as production.
const vercel = JSON.parse(readFileSync(new URL('./vercel.json', import.meta.url), 'utf8'));
const productionHeaders = Object.fromEntries(
  vercel.headers.find((h) => h.source === '/(.*)').headers.map(({ key, value }) => [key, value]),
);

export default defineConfig({
  root: '.',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        // Libraries in their own chunk, so an app release doesn't re-download them.
        codeSplitting: {
          groups: [{ name: 'vendor', test: /node_modules/ }],
        },
      },
    },
  },
  preview: {
    headers: productionHeaders,
  },
  plugins: [
    VitePWA({
      // Ask before switching to a new version (see src/js/pwa.js).
      registerType: 'prompt',
      // The app registers the worker itself, through virtual:pwa-register.
      injectRegister: false,
      // Same file name as the old hand-written worker, so installed copies
      // pick up this one as an update of the old.
      filename: 'sw.js',
      // public/manifest.json stays the manifest.
      manifest: false,
      workbox: {
        globPatterns: ['**/*.{html,js,css,woff2,png,svg,json}'],
        navigateFallback: 'index.html',
        // Vercel serves its analytics script here; never answer it from the cache.
        navigateFallbackDenylist: [/^\/_vercel\//],
        cleanupOutdatedCaches: true,
        // Plex servers and plex.tv are other origins: never cached.
      },
    }),
  ],
});
