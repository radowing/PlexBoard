# PlexBoard - notes for Claude Code sessions

Read this first, then `docs/ROADMAP.md` for what is done and what is next.

## What this is

A client-only PWA dashboard for a Plex Media Server: vanilla JS (ES modules), Vite, Chart.js, hosted on Vercel. There is no backend. The browser talks to plex.tv (sign-in, server discovery) and straight to the user's Plex server.

## Layout

- `index.html` - the whole app shell: setup modal plus four tab views (Overview, Sessions, History, Stats).
- `src/js/main.js` - bootstrap, event wiring, keyboard shortcuts, service worker registration.
- `src/js/state.js` - the single mutable `state` object shared by every module.
- `src/js/api.js` - shared Plex request helpers, metadata/duration cache, account names.
- `src/js/auth.js` / `src/js/connection.js` - Plex PIN sign-in, then server discovery and connection.
- `src/js/clientId.js` - this browser's `X-Plex-Client-Identifier`.
- `src/js/timers.js` - the 2 s poll and the refresh ring.
- `src/js/ui/*.js` - one module per tab, plus `charts.js`, `icons.js`, `core.js`.
- `src/css/style.css` - one stylesheet; design tokens at the top, light theme overrides, then responsive rules.
- `public/sw.js` - hand-written service worker. Bump `CACHE_NAME` when cached assets change.

## Rules that keep it safe and correct

- **Escape every Plex string before it goes into `innerHTML`**: use `escapeHtml()` from `utils.js`. Titles, user names, device, library and server names can be set by other people, and the page holds the Plex token. Never use inline event handlers (`onerror=""` etc.). For broken avatar images, set `data-fallback` and the handler in `main.js` takes over.
- **Days shown to the user use `localDateKey()`**, never `toISOString().slice(0, 10)` (that is UTC).
- **Plex requests send `getPlexHeaders()`**; the client ID comes from `clientId.js`, never a constant.
- **Don't add `outline: none`** without a visible `:focus-visible` replacement.
- History filtering is server-side (`accountID`); `state.currentHistoryUserFilter` holds an account ID.

## Commands

- `npm ci`, `npm run dev` (port 5173), `npm run build`, `npm run preview` (port 4173).
- There are no automated tests or linter yet (planned in Phase 2). Until then, verify changes in a browser against a mock Plex server: see "Testing without a Plex server" in `docs/ROADMAP.md`.

## Working conventions

- Branches: `claude/<what-it-does>`, e.g. `claude/phase2-tooling-and-tests`. Not random names.
- Changes go through a pull request to `main`; one PR per phase or topic.
- Keep `README.md` and `docs/ROADMAP.md` up to date in the same PR as the change.
- In cloud sessions, plex.tv and the user's server are not reachable, so real-server checks are done by the user.
