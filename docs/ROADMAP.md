# PlexBoard upgrade roadmap

Where the upgrade stands. Update this file in every PR that moves an item.

Status key: ✅ done · 🔄 in review · ⬜ not started

Last updated: 2026-12-21

## Phase 1 - Security, accessibility and bug fixes ✅

Merged in [radowing/PlexBoard#2](https://github.com/radowing/PlexBoard/pull/2), branch `claude/phase1-security-a11y-bugfixes`.

- ✅ Escape all Plex-supplied text before it goes into the page (stopped an XSS that could read the Plex token)
- ✅ Remove inline `onerror` handlers; CSV export neutralises spreadsheet formulas
- ✅ Connection help shows this page's exact origin (no more `*` / CORS-extension advice)
- ✅ Keyboard focus ring visible on nav, links, buttons; pinch-zoom allowed
- ✅ Stats days bucketed in local time, not UTC
- ✅ Resolution badge `4K` / `SD` instead of `4kp`
- ✅ History user filter is server-side (`accountID`) and lists every account
- ✅ Session polling never overlaps (in-flight guard + 10 s timeout); mini list not rebuilt every poll
- ✅ Per-browser client identifier instead of the shared `plexboard-webapp`
- ✅ Metadata requests de-duplicated; missing thumbs/years cached
- ✅ 401 clears the stored login (no reload loop); history rows span all 6 columns

**Still to check on a real Plex server (user):** the History user filter, especially the owner account (`accountID=1`), and that nothing errors. Plex will list each browser as a new device once, because of the new client ID.

## Phase 2 - Foundation 🔄

All items done on branch `claude/phase2-foundation`, in review in [radowing/PlexBoard#4](https://github.com/radowing/PlexBoard/pull/4) (one PR for the whole phase).

- 🔄 Mock Plex server (`tests/mock-plex`) + Playwright e2e tests (`tests/e2e`, desktop and phone), run in GitHub Actions (`.github/workflows/ci.yml`)
- 🔄 ESLint + Prettier (+ `madge` against import cycles); Vitest unit tests
- 🔄 Upgrade Vite (6 → 8)
- 🔄 Chart.js bundled from npm, only bar/line/doughnut registered (`src/js/chartSetup.js`); libraries in their own `vendor` chunk
- 🔄 Geist self-hosted from `@fontsource-variable/geist` (per-script subsets); Inter, Google Fonts and the `vercel.com/font` hotlink gone. (The `geist` package only exports Next.js loaders.)
- 🔄 Dead code removed: password toggle, `pollingIntervalSelect`, `statusPollTimer`, `statsPlaybackMethodChartInstance`, 45 unused CSS classes
- 🔄 History user filter lists only people who can use the server now (owner, Home members, current shares, from plex.tv `/api/users`); falls back to every account if plex.tv can't say. Requested by the user
- 🔄 No circular imports: `src/js/events.js` bus; `ui/setupModal.js`
- 🔄 One HTTP client (`src/js/http.js`): token in the `X-Plex-Token` header (in URLs only for `<img>` and the websocket), timeout, de-dupe, retry/backoff, `PlexHttpError`, 401 → sign out
- 🔄 Rendering with lit-html (`src/js/ui/lit.js`); ESLint rejects `innerHTML`
- 🔄 Stats history cached in IndexedDB with incremental download (`historyStore.js`, `statsHistory.js`); aggregation in a Web Worker (`stats.worker.js`)
- 🔄 Live updates over Plex's notification websocket (`liveUpdates.js`); polling slows to 10 s while it is open, back to 2 s without it
- 🔄 vite-plugin-pwa (Workbox) instead of the hand-written service worker; "new version" bar; bfcache forced reload removed
- 🔄 `vercel.json` security headers: Content-Security-Policy (no inline script), `Referrer-Policy: no-referrer`, `X-Content-Type-Options`, `frame-ancestors 'none'`, Permissions-Policy

Bugs found and fixed along the way:

- Elements that start with the `hidden` class never showed: the server picker for accounts with several servers, sign-in progress, "popup blocked" link, connection warning banner, Stats loading and error states (`setVisible()` now).
- With no platform data the Stats platform chart lost its `<canvas>` and never came back.
- The CSV file name used the UTC date.
- Metadata that failed for a network reason was cached as missing for good.
- On the sign-in screen the "new version" bar would have been covered by the modal.

**Still to check on a real Plex server and on Vercel (user):**

- Sign-in with a Plex PIN; with several servers, the server picker now appears.
- History user filter: only current people listed. This needs plex.tv `/api/users` to answer the browser (CORS); if it doesn't, the console shows "Could not read the current accounts" and every account is listed as before.
- Live updates: start/pause/stop something and the Sessions tab should change within a second. If the console shows websocket errors, polling carries on every 2 s.
- Nothing is blocked by the Content-Security-Policy (browser console, "Refused to …"), Vercel Analytics included.
- Stats: a second visit is faster (only new plays download); Refresh downloads everything.
- After the next deploy, an installed or open copy shows the "new version" bar.

## Phase 3 - Features and design ⬜

- ⬜ Landing page + demo mode with fake data
- ⬜ Redirect sign-in instead of the popup; server switcher
- ⬜ Sessions: detail drawer (source vs stream, transcode reason, bitrate, IP), stop-stream for admins, new-stream toast
- ⬜ History: server-side filters (library, type, date), search, full CSV export, row details
- ⬜ Stats: date range picker, top-users leaderboard, direct play vs transcode chart, change vs previous period, day × hour heatmap
- ⬜ Overview: chart tooltips, longer bandwidth window with peaks, "Recently added"; show Libraries/Version cards on phones
- ⬜ Settings panel (poll interval, theme, 12/24 h); confirm + toast on "Scan All"
- ⬜ Accessibility: contrast of `--text-faint` (1.9:1 dark, 1.5:1 light) and `--text-muted` (4.2:1); chart text alternatives; `aria-current`, `aria-live`; `prefers-reduced-motion`
- ⬜ Manifest: consistent colours, `id`, shortcuts, screenshots; Open Graph tags; load Vercel Analytics only in production

## Phase 4 - Optional collector ⬜

An optional small service (Docker or serverless) that records sessions continuously for real watch time, partial plays, long-term bandwidth and alerts. It breaks the "no backend" promise, so it needs a separate decision.

## Testing without a Plex server

Everything below runs offline; plex.tv and a real server are never contacted.

- `npm run check` runs `npm run lint`, `npm run lint:cycles`, `npm run format:check`, `npm test` (Vitest unit tests in `tests/unit`, run in the `America/New_York` time zone so UTC day bugs show up; DOM tests use happy-dom, IndexedDB tests fake-indexeddb) and the build.
- `npm run test:e2e` builds the app, starts `vite preview` on port 4173 and the mock server on port 32400, and runs the Playwright tests in `tests/e2e` on a desktop and a phone viewport. In a fresh checkout run `npx playwright install chromium` once first. `vite preview` sends the headers from `vercel.json`, so the tests run under the production Content-Security-Policy.
- `npm run mock` starts the mock server on its own (token `mock-token`; `PORT` and `SLOW_MS` env vars). To use it by hand, open the app and run in the console: `localStorage.plexUrl = 'http://127.0.0.1:32400'; localStorage.plexToken = 'mock-token'; location.reload()`.
- The mock answers `/`, `/identity`, `/status/sessions`, `/status/sessions/history/all` (honours `X-Plex-Container-Start/Size` and `accountID`), `/library/sections`, `/library/sections/:id/all|refresh`, `/library/metadata/:id`, `/accounts`, `/devices` and `/photo/:/transcode`, plus the notification websocket `/:/websockets/notifications`. A wrong token gets 401. Test hook: `POST /__mock/notify` sends its JSON body to every open websocket. Its data is in `tests/mock-plex/data.js`. Some titles and names are hostile HTML: if one runs, it sets `window.__xss` and the test fails.
- The e2e fixture (`tests/e2e/fixtures.js`) stubs plex.tv (`/api/v2/user`, `/api/users`; the sign-in tests stub the PIN and resources calls), blocks every other outside host, and fails a test on an uncaught page error or a Content-Security-Policy violation. Service workers are blocked except in `pwa.spec.js`.
- What the mock cannot show: real Plex quirks (owner rows as `accountID` 0 or 1, relay connections, CORS on a real server). Those are still checked by the user on their own server.
