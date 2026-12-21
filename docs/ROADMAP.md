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

Tooling and tests: branch `claude/phase2-tooling-and-tests`.

- 🔄 Mock Plex server (`tests/mock-plex`) + Playwright e2e tests (`tests/e2e`), run in GitHub Actions (`.github/workflows/ci.yml`)
- 🔄 ESLint + Prettier; Vitest for `utils.js` and the stats aggregation (now a pure `aggregateStats()` in `src/js/statsAggregate.js`)
- ⬜ History user filter lists only accounts that still have access (the owner plus current shares from plex.tv), not every account that ever had history. Requested by the user; needs a mock test and a check on the real server
- ⬜ `vercel.json` security headers: Content-Security-Policy, `Referrer-Policy: no-referrer`, `X-Content-Type-Options`, `frame-ancestors`
- ⬜ Bundle Chart.js from npm (currently unpinned from jsDelivr, no integrity check, render-blocking); register only bar/line/doughnut
- ⬜ Self-host the Geist font (`geist` package); drop Inter / Google Fonts and the `vercel.com/font` hotlink
- ⬜ One API client: timeout, abort, de-dupe, retry/backoff, 401 handling; token in the header only (keep it in URLs only for `<img>`)
- ⬜ Remove circular imports (Vite warns three times); small shared store
- ⬜ Rendering with lit-html (escapes by default, updates only what changed)
- ⬜ Remove dead code: password toggle, `pollingIntervalSelect`, `statusPollTimer`, `statsPlaybackMethodChartInstance`, ~45 unused CSS classes
- ⬜ Stats cached in IndexedDB with incremental fetch; aggregation in a Web Worker
- ⬜ Live updates via Plex websocket notifications instead of polling
- ⬜ vite-plugin-pwa (Workbox) instead of the hand-bumped service worker; "new version" prompt; drop the bfcache forced reload
- ⬜ Upgrade Vite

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

- `npm run lint`, `npm run format:check`, `npm test` (Vitest unit tests in `tests/unit`, run in the `America/New_York` time zone so UTC day bugs show up).
- `npm run test:e2e` builds the app, starts `vite preview` on port 4173 and the mock server on port 32400, and runs the Playwright tests in `tests/e2e` on a desktop and a phone viewport. In a fresh checkout run `npx playwright install chromium` once first.
- `npm run mock` starts the mock server on its own (token `mock-token`; `PORT` and `SLOW_MS` env vars). To use it by hand, open the app and run in the console: `localStorage.plexUrl = 'http://127.0.0.1:32400'; localStorage.plexToken = 'mock-token'; location.reload()`.
- The mock answers `/`, `/identity`, `/status/sessions`, `/status/sessions/history/all` (honours `X-Plex-Container-Start/Size` and `accountID`), `/library/sections`, `/library/sections/:id/all|refresh`, `/library/metadata/:id`, `/accounts`, `/devices` and `/photo/:/transcode`. Its data is in `tests/mock-plex/data.js`. Some titles and names are hostile HTML: if one runs, it sets `window.__xss` and the e2e fixture fails the test.
- The e2e fixture (`tests/e2e/fixtures.js`) stubs plex.tv, serves Chart.js from `node_modules` in place of the CDN, blocks every other outside host, and fails a test on any uncaught page error.
- What the mock cannot show: real Plex quirks (owner rows as `accountID` 0 or 1, relay connections, CORS on a real server). Those are still checked by the user on their own server.
