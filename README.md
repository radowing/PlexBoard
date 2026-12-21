# PlexBoard

[![CI](https://github.com/radowing/PlexBoard/actions/workflows/ci.yml/badge.svg)](https://github.com/radowing/PlexBoard/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

A fast, good-looking dashboard for your Plex Media Server that runs entirely in your browser. See who is watching right now, what they watched before, and how your server is used over time. No backend, nothing to install on the server.

**[Open PlexBoard](https://plexboard-app.vercel.app/)** · **[Try the demo](https://plexboard-app.vercel.app/?demo)** (made-up data, no Plex account needed)

![PlexBoard overview: live bandwidth, active streams and libraries](docs/screenshots/overview.png)

## Features

- **Live sessions.** Every stream with poster, progress, quality, user, device and bandwidth. Direct play, direct stream and transcode are told apart. Updates arrive over Plex's notification websocket, so a play that starts or stops shows up within a second.
- **Overview.** Active and transcoding streams, live LAN and WAN bandwidth, library sizes, and a "Scan All Libraries" button.
- **History.** Every play, newest first, with poster, user, date, duration and device. The user filter runs on the server, so it covers your whole history. It lists only the people who can use your server now. Export to CSV.
- **Statistics for the last 30 days.** Plays per day, watch time, content types, platforms, the most played titles, and the hours your server is busiest. History is cached in your browser, so later visits download only new plays.
- **Made for every screen.** Sidebar on desktop, bottom tab bar on phones, light and dark themes. Text meets WCAG AA contrast in both themes, and the keyboard shows where you are. Installable as an app (PWA) that opens offline and tells you when a new version is ready.
- **Keyboard shortcuts.** `1` to `4` switch tabs, `R` refreshes.

| Sessions                                                                                    | History                                                                      |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| ![Active sessions with posters, progress and stream quality](docs/screenshots/sessions.png) | ![Watch history with users, dates and devices](docs/screenshots/history.png) |

| Statistics                                                                                                      | Light theme                                                             |
| --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| ![Statistics: plays over time, content types, peak hours, top titles and platforms](docs/screenshots/stats.png) | ![The overview in the light theme](docs/screenshots/overview-light.png) |

<p align="center">
  <img src="docs/screenshots/phone-overview.png" width="30%" alt="Overview on a phone">
  <img src="docs/screenshots/phone-sessions.png" width="30%" alt="Sessions on a phone">
  <img src="docs/screenshots/phone-stats-light.png" width="30%" alt="Statistics on a phone, light theme">
</p>

## Privacy and security

PlexBoard has no server of its own. Your browser talks to plex.tv (to sign in and find your servers) and directly to your Plex server. Nothing else sees your data.

- Your Plex token and server address stay in your browser's local storage. The token is sent in a request header, never in a page address, except for poster images and the live-updates websocket, which can't send headers.
- Everything that comes from Plex is shown as text, never as HTML. A strict Content-Security-Policy (`vercel.json`) blocks scripts from anywhere else.
- The hosted copy at plexboard-app.vercel.app counts page views with [Vercel Web Analytics](https://vercel.com/docs/analytics/privacy-policy), which uses no cookies and sees no Plex data. A copy you host yourself counts nothing, unless you host it on Vercel and turn Web Analytics on.

Found a security problem? See [SECURITY.md](SECURITY.md).

## Using it

1. Open [plexboard-app.vercel.app](https://plexboard-app.vercel.app/), or your own copy.
2. Click **Sign in with Plex** and approve PlexBoard in the Plex window that opens.
3. If your account has several servers, pick one. PlexBoard remembers it.

To leave, use the sign-out button at the top right. It removes the stored token from your browser.

### If PlexBoard can't reach your server

The browser connects to your server directly, so two things have to be right:

- **Secure connection.** PlexBoard is served over HTTPS, and browsers block plain-HTTP requests from an HTTPS page. Your server needs a secure connection (Plex sets this up by default; check **Settings → Network → Secure connections** in Plex).
- **Allowed origins.** If your browser reports a CORS error, add PlexBoard's address (for example `https://plexboard-app.vercel.app`) to your server's allowed origins in Plex's network settings (**Show Advanced**). Add only that address. Don't use `*`, and don't install browser extensions that turn off CORS.

## Host your own copy

PlexBoard is a static site: `npm run build` puts everything in `dist/`.

- **Vercel:** import the repository. `vercel.json` already sets the security headers.
- **Anywhere else** (Netlify, Cloudflare Pages, nginx, GitHub Pages, ...): serve `dist/`, and send the headers from `vercel.json`, the Content-Security-Policy above all. The app works without them, but they are a large part of what keeps your token safe.

Remember to add your copy's address to your Plex server's allowed origins if you get CORS errors.

## Development

You need [Node.js](https://nodejs.org/) 22 or newer.

```bash
npm ci
npm run dev
```

Open `http://localhost:5173/?demo` to work without a Plex server, or sign in to your own.

```bash
npm run check      # ESLint, import-cycle check, Prettier, unit tests, build
npm run test:e2e   # Playwright against a mock Plex server
```

Built with vanilla JavaScript (ES modules), [lit-html](https://lit.dev/docs/libraries/standalone-templates/), [Chart.js](https://www.chartjs.org/), [Vite](https://vitejs.dev/) and [vite-plugin-pwa](https://vite-pwa-org.netlify.app/), with the [Geist](https://vercel.com/font) font. Tests use [Vitest](https://vitest.dev/) and [Playwright](https://playwright.dev/).

[CONTRIBUTING.md](CONTRIBUTING.md) explains how the code is laid out, the rules that keep it safe, and how the tests run without a real Plex server. [CHANGELOG.md](CHANGELOG.md) lists what changed.

## Contributing

Bug reports and ideas are welcome in [Issues](https://github.com/radowing/PlexBoard/issues). Pull requests are welcome too. The maintainer reviews each one and decides what is merged; please open an issue first for anything large. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). You can use, copy, change and share PlexBoard, also commercially, as long as the copyright notice stays with it.

PlexBoard is an independent project. It is not affiliated with, endorsed by or sponsored by Plex, Inc. "Plex" is a trademark of Plex, Inc. Platform names and logos shown in the statistics belong to their owners.
