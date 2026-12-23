# PlexBoard - notes for Claude Code sessions

Read this first. `CONTRIBUTING.md` has the same rules for people, plus how the tests run without Plex; `CHANGELOG.md` says what changed.

## What this is

A client-only PWA dashboard for a Plex Media Server: vanilla JS (ES modules), lit-html, Vite, Chart.js, Workbox, hosted on Vercel. There is no backend. The browser talks to plex.tv (sign-in, server discovery) and straight to the user's Plex server.

## Layout

- `index.html` - the whole app shell: setup modal plus four tab views (Overview, Sessions, History, Stats), and the "new version" bar.
- `public/boot.js` - the only script before the app: analytics queue and the sign-in precheck (no inline scripts, see CSP).
- `src/js/main.js` - bootstrap and wiring: DOM listeners, keyboard shortcuts, and who reacts to which event.
- `src/js/events.js` - tiny `on`/`emit` bus ('tab', 'theme', 'poll', 'refresh', 'live', 'unauthorized', 'signedOut', 'pictures', 'showHistory', 'playbackStopped'). Lower modules emit; `main.js` reacts. This is what keeps imports one-way.
- `src/js/state.js` - the single mutable `state` object shared by every module.
- `src/js/http.js` - every request: `plexRequest`, `serverGet`, `plexTvRequest`, `imageUrl`, `PlexHttpError`.
- `src/js/api.js` - Plex data helpers: devices, metadata/duration cache, account names, current accounts, machine ID.
- `src/js/auth.js` / `src/js/connection.js` - Plex PIN sign-in, then server discovery, connection, sign-out, session expiry.
- `src/js/clientId.js` - this browser's `X-Plex-Client-Identifier`.
- `src/js/timers.js` - the 2 s poll and the refresh ring; each poll adds one bandwidth chart point, so ring and chart keep the same beat. `src/js/liveUpdates.js` - Plex notification websocket (refreshes sessions in between, without a chart point).
- `src/js/demo.js`, `src/js/demo/` - the demo (`?demo`): made-up data, and a stand-in for Plex that `http.js` uses while `state.demo` is set. A new Plex endpoint needs a route there too.
- `src/js/statsRanges.js` (the time ranges and their chart buckets, pure), `statsAggregate.js` (pure aggregation and lookups), `statsHistory.js` (incremental sync), `historyStore.js` (IndexedDB; `coveredSince` is how far back the stored plays are complete), `statsCompute.js` + `stats.worker.js` (Web Worker).
- `src/js/plays.js` - loads plays through that store, for Stats and History. `src/js/historyFilters.js` - the History filters, titles and day groups (pure).
- `src/js/currentAccounts.js` - reads plex.tv `/api/users` for the History user filter, and profile pictures from it and `/api/home/users`.
- `src/js/titles.js` - the names lengths and posters are remembered under, and the estimates for deleted titles (pure). `src/js/posterStore.js` (IndexedDB) and `src/js/ui/savedPosters.js` keep copies of posters: call `rememberPosters()` with plays or sessions.
- `src/js/recentlyAdded.js` - names and groups what `/library/recentlyAdded` lists, for the Overview (pure).
- `src/js/playbackClock.js` - where a stream is between Plex's position reports (pure). `viewOffset` can be many seconds old: never show or compare it directly.
- `src/js/sessionInfo.js` - how a stream is delivered (pure). While Plex transcodes, a session's `Media` is what it sends; the file is in `state.sourceMedia`.
- `src/js/pwa.js` - service worker registration (vite-plugin-pwa, configured in `vite.config.js`).
- `src/js/ui/overview.js` - the sessions fetch, the stream count and when the slow cards reload. Its cards: `today.js`, `bandwidth.js`, `recentlyAdded.js`, `libraries.js`; the stream list is in `sessions.js`.
- `src/js/ui/*.js` - one module per tab, plus `charts.js`, `icons.js`, `core.js` (DOM cache, `setVisible`, feedback, theme), `lit.js` (`renderInto`, `trusted`), `avatar.js` (profile pictures), `poster.js`, `tooltip.js` (`tip()` in a template, `setTip()` elsewhere), `sessionDetails.js` (the session dialog), `setupModal.js`, `updatePrompt.js`.
- `src/css/style.css` - one stylesheet; design tokens at the top, light theme overrides, then responsive rules.
- `vercel.json` - security headers (CSP etc.); `vite preview` sends the same ones.
- `tests/unit` (Vitest), `tests/e2e` (Playwright), `tests/mock-plex` (fake Plex server).

## Rules that keep it safe and correct

- **Render with lit-html** (`renderInto` from `ui/lit.js`), never `innerHTML` (ESLint rejects it). Titles, user names, device, library and server names can be set by other people, and the page holds the Plex token. `trusted()` is only for markup written in this repo (the SVG icons). Once lit renders a container, only `renderInto` may change it.
- **No inline scripts or `on…=""` handlers**: the Content-Security-Policy in `vercel.json` blocks them (and the e2e tests fail on any CSP violation). New hosts the page must reach need a CSP change.
- **Days shown to the user use `localDateKey()`**, never `toISOString().slice(0, 10)` (that is UTC).
- **Plex requests go through `http.js`**: the token goes in the `X-Plex-Token` header, never in a URL, except `<img>` (`imageUrl()`) and the websocket. The client ID comes from `clientId.js`, never a constant.
- **Show and hide with `setVisible()`**, not `style.display`: `.hidden` is `display: none !important` and wins over inline styles.
- **Don't add `outline: none`** without a visible `:focus-visible` replacement.
- **Text contrast is WCAG AA in both themes** (`tests/e2e/contrast.spec.js`): text uses `--text-primary/secondary/muted`, gold text uses `--accent-fg`; `--text-faint` is for decoration only.
- History filters live in `state.historyFilters`. A user alone is filtered by the server (`accountID`); Plex can't search, so everything else runs in the browser on the stored plays (`historyFilters.js`, `needsLocalPlays`).

## Commands

- `npm ci`, `npm run dev` (port 5173), `npm run build`, `npm run preview` (port 4173).
- `npm run check` = ESLint + import-cycle check + Prettier check + unit tests + build. Run it before every commit.
- `npm run test:e2e`: Playwright against the production build and the mock Plex server (`tests/mock-plex`, `npm run mock`). In cloud sessions the browser is pre-installed: don't run `playwright install`. See "Testing without a Plex server" in `CONTRIBUTING.md`.
- CI (`.github/workflows/ci.yml`) runs all of the above on every pull request.
- Add or update a test with each change: unit tests for pure logic (put it in a module without DOM or `state`, like `statsAggregate.js`), e2e for what the user sees. New Plex endpoints need a route in the mock server.
- `index.html` is not formatted by Prettier (its HTML output is poor); keep its existing style by hand.
- The service worker is generated by vite-plugin-pwa at build time; there is no cache version to bump.

## Working conventions

- The repository is public and MIT-licensed. Everything in it (code, comments, docs, commit messages, PR text) is in English.
- Branches: `claude/<what-it-does>`, e.g. `claude/demo-and-open-source`. Not random names.
- Changes go through a pull request to `main`, one per piece of work, opened when that work is done (the maintainer's preference).
- Keep `README.md` (and its screenshots in `docs/screenshots/`, taken from the demo) and `CHANGELOG.md` up to date in the same PR as the change.
- In cloud sessions, plex.tv and the user's server are not reachable, so real-server checks are done by the user.
