# Contributing to PlexBoard

Thanks for taking an interest. PlexBoard is maintained by one person, who reviews every change and decides what is merged. Bug reports, ideas and pull requests are all welcome. For anything larger than a small fix, please open an issue first so we can agree on the approach before you spend time on it.

## Reporting a bug

Open an [issue](https://github.com/radowing/PlexBoard/issues/new/choose) and include:

- what you did, what you expected, and what happened instead;
- your browser and device, and whether PlexBoard is installed as an app;
- your Plex Media Server version (top bar, next to the server name);
- anything in the browser console (F12) that looks related.

**Never paste your Plex token**, a full server address or a screenshot that shows either. For security problems, follow [SECURITY.md](SECURITY.md) instead of opening an issue.

## Setting up

You need Node.js 22 or newer.

```bash
npm ci
npm run dev        # http://localhost:5173
```

Open `http://localhost:5173/?demo` to run on made-up data, or sign in to your own server. Your server must allow requests from `http://localhost:5173` (see "If PlexBoard can't reach your server" in the README).

## How the code is laid out

PlexBoard is a client-only PWA: vanilla JavaScript (ES modules), lit-html for rendering, Chart.js for charts, Vite to build, Workbox (vite-plugin-pwa) for the service worker. There is no backend: the browser talks to plex.tv (sign-in, server discovery) and straight to the Plex server.

- `index.html` - the whole app shell: the sign-in card, the four tabs (Overview, Sessions, History, Stats) and the "new version" bar.
- `public/` - files served as they are. `boot.js` is the only script that runs before the app: it sets the theme and shows the splash (no inline scripts, see the CSP below).
- `src/js/` - what holds the app together: `main.js` (bootstrap, and who reacts to which event), `events.js` (a tiny `on`/`emit` bus), `state.js` (the single shared `state` object), `routes.js` and `navigation.js` (the address of each tab, filtered history and user page), `timers.js` (the 2-second poll and the refresh ring), `pwa.js`, `utils.js`.
- `src/js/plex/` - talking to Plex.
  - `http.js` - every request goes through here: `plexRequest`, `serverGet`, `plexTvRequest`, `imageUrl`, `PlexHttpError`.
  - `api.js` (devices, lengths, account names), `currentAccounts.js` (who can use the server now), `liveUpdates.js` (the notification websocket).
  - `auth.js`, `connection.js`, `clientId.js` - PIN sign-in, server discovery, connection, sign-out.
  - `sessionInfo.js` (how a stream is delivered) and `playbackClock.js` (where it is between Plex's position reports): pure.
- `src/js/data/` - the watch history and what is worked out from it, without any DOM.
  - `plays.js` loads plays through the browser's store: `statsHistory.js` (incremental download), `historyStore.js` (IndexedDB).
  - `statsRanges.js`, `statsAggregate.js` (pure), run in a Web Worker by `statsCompute.js` and `stats.worker.js`. `historyFilters.js` - the History filters (pure).
  - `titles.js` - what is remembered of titles that are deleted later, and estimates of their length (pure). `posterStore.js` - copies of their posters.
  - `recentlyAdded.js`, `libraryColors.js` - for the Overview (pure).
- `src/js/ui/` - what is on the screen: `overview/` and `stats/` (with the user page), `sessions/` (with the details dialog), `history.js`, `setupModal.js`, `splash.js` (the logo while the app opens), `updatePrompt.js`. `shared/` has what several of them use: `lit.js`, `core.js`, `tooltip.js`, posters, avatars, icons.
- `src/js/demo/` - the demo (`?demo`): made-up data and a stand-in for Plex that answers in the page.
- `src/css/style.css` - one stylesheet: design tokens at the top, the light theme, then responsive rules.
- `tests/` - `unit/` (in the folders of `src/js/`), `e2e/`, and the fake server in `mock-plex/`.
- `scripts/screenshots.js` - takes the README's screenshots from the demo (`npm run screenshots`).
- `vercel.json` - security headers, including the Content-Security-Policy. `vite preview` sends the same ones.

Lower modules emit events and `main.js` reacts, so imports only go one way (`npm run lint:cycles` checks this). A name appears once in `data/` for the logic and once in `ui/` for the card, such as `recentlyAdded.js`.

## Rules that keep it safe and correct

The page holds the user's Plex token, and titles, user names and device names can be set by other people. So:

- **Render with lit-html** (`renderInto` from `ui/shared/lit.js`), never `innerHTML` (ESLint rejects it). `trusted()` is only for markup written in this repository, such as the SVG icons. Once lit renders a container, only `renderInto` may change it.
- **No inline scripts or `on…=""` handlers.** The Content-Security-Policy blocks them, and the e2e tests fail on any CSP violation. A new host the page must reach needs a CSP change in `vercel.json` (`vite preview` reads it too).
- **Plex requests go through `http.js`.** The token goes in the `X-Plex-Token` header, never in a URL, except for `<img>` (`imageUrl()`) and the websocket. The client ID comes from `clientId.js`.
- **Days shown to the user use `localDateKey()`**, never `toISOString().slice(0, 10)`, which is UTC.
- **Show and hide with `setVisible()`**, not `style.display`.
- **Few colours, one meaning each:** gold wherever one colour is enough. To tell things apart, kinds of plays use `--type-*`, delivery `--method-*`, LAN and WAN `--net-*`, in every tab.
- **Keep text readable:** text colours must reach 4.5:1 contrast in both themes (`tests/e2e/contrast.spec.js` checks). `--text-faint` is for decoration only.
- **Don't add `outline: none`** without a visible `:focus-visible` replacement.

## Checks and tests

Run this before every commit; CI runs the same on every pull request:

```bash
npm run check      # ESLint, import cycles, Prettier, unit tests, build
npm run test:e2e   # Playwright, desktop and phone
```

Add or update a test with each change: unit tests for pure logic (keep it in a module without DOM or `state`, like `statsAggregate.js`), end-to-end tests for what the user sees. A new Plex endpoint needs a route in the mock server, and in the demo (`src/js/demo/demoServer.js`) so the demo keeps working.

`index.html` is not formatted by Prettier (its HTML output is poor): keep its style by hand.

### Testing without a Plex server

Everything below runs offline. plex.tv and real servers are never contacted.

- `npm run check` runs the unit tests in `tests/unit` with Vitest, in the `America/New_York` time zone so that bugs which bucket days in UTC show up. DOM tests use happy-dom, IndexedDB tests fake-indexeddb.
- `npm run test:e2e` builds the app, starts `vite preview` on port 4173 and the mock Plex server on port 32400, and runs the Playwright tests in `tests/e2e` on a desktop and a phone viewport. In a fresh checkout, run `npx playwright install chromium` once first. `vite preview` sends the headers from `vercel.json`, so the tests run under the production Content-Security-Policy.
- `npm run mock` starts the mock server on its own (token `mock-token`; `PORT` and `SLOW_MS` environment variables). To use it by hand, open the app and run in the console: `localStorage.plexUrl = 'http://127.0.0.1:32400'; localStorage.plexToken = 'mock-token'; location.reload()`.
- The mock answers `/`, `/identity`, `/status/sessions`, `/status/sessions/terminate` (which stops nothing), `/status/sessions/history/all` (with `X-Plex-Container-Start/Size` and `accountID`), `/library/recentlyAdded`, `/library/sections`, `/library/sections/:id/all|refresh`, `/library/metadata/:id` (or several IDs, separated by commas), `/accounts`, `/devices` and `/photo/:/transcode`, plus the notification websocket `/:/websockets/notifications`. A wrong token gets 401. `POST /__mock/notify` sends its JSON body to every open websocket. Its data is in `tests/mock-plex/data.js`. Some titles and names are hostile HTML on purpose: if one runs, it sets `window.__xss` and the test fails.
- The e2e fixture (`tests/e2e/fixtures.js`) stubs plex.tv, blocks every other outside host, and fails a test on an uncaught page error or a Content-Security-Policy violation. Service workers are blocked except in `pwa.spec.js`.
- What the mock can't show: real Plex quirks (the owner's rows as account 0 or 1, relay connections, CORS on a real server). Check those on a real server.

## Pull requests

- Branch from `main` and keep each pull request to one change.
- Update `README.md` when what users see changes, and add a line to `CHANGELOG.md`.
- Make sure `npm run check` and `npm run test:e2e` pass.
- By sending a pull request you agree that your contribution is licensed under the [MIT License](LICENSE), like the rest of the project.
