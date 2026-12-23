# PlexBoard - notes for Claude Code sessions

A client-only PWA dashboard for a Plex server: vanilla JS (ES modules), lit-html, Vite, Chart.js, hosted on Vercel. `CONTRIBUTING.md` has the file layout, the safety rules and how the tests run without Plex: read it before changing code. Each module says at its top what it does.

## Easy to get wrong

- Lower modules `emit` (`events.js`), `main.js` reacts: imports go one way.
- `viewOffset` can be many seconds old: use `playbackClock.js`. While Plex transcodes, a session's `Media` is what it sends; the file is in `state.sourceMedia`.
- The bandwidth chart gets one point per poll, in step with the refresh ring.
- Go places with `goTo()` (`navigation.js`), not `switchTab()`, so that the address follows.
- Minimal colour: gold wherever one is enough. Others only to tell things apart, one meaning each (`--type-*`, `--method-*`, `--net-*` in `style.css`).
- A new Plex endpoint needs a route in the mock server and in the demo.
- `index.html` is formatted by hand.

## Working here

- `npm run check` before every commit, `npm run test:e2e` before a pull request. Don't run `playwright install` in cloud sessions.
- plex.tv and the user's server are not reachable from cloud sessions: the user checks those.
- Everything in the repository is in English. Branches are `claude/<what-it-does>`; one pull request to `main` per piece of work, merged by the maintainer.
- `README.md`, its screenshots (`npm run screenshots`) and `CHANGELOG.md` change in the same pull request.
