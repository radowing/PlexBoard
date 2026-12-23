# PlexBoard

[![CI](https://github.com/radowing/PlexBoard/actions/workflows/ci.yml/badge.svg)](https://github.com/radowing/PlexBoard/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

I run a Plex server for family and friends, and I wanted one place to see what's going on: who is watching right now, what they watched before, and how the server is used over time. I wanted it fast, nice to look at, and without installing anything next to Plex. So I built PlexBoard: a dashboard that runs entirely in your browser, with no backend at all.

It started as a small personal project and turned into something I really enjoy working on. I hope it's useful to you too.

**[Open PlexBoard](https://plexboard-app.vercel.app/)** · **[Try the demo](https://plexboard-app.vercel.app/?demo)** (made-up data, no Plex account needed)

![PlexBoard overview: today's numbers, live bandwidth, active streams, recently added titles and libraries](docs/screenshots/overview.png)

## What it does

- **Live sessions.** Every stream with poster, progress, user, device and bandwidth. Direct play, direct stream and transcode are told apart, with what is converted to what. Tap one for the details, or to stop it with a message (needs Plex Pass). Updates arrive over Plex's notification websocket, so a play that starts or stops shows up within a second.
- **Overview.** Everything on one screen: who is watching and how far they are, today's plays, watch time and users compared with yesterday by the same time, live LAN and WAN bandwidth, posters of what was added recently, and your libraries with a "Scan All Libraries" button.
- **History.** Every play, day by day, with poster, user, time, duration and device. Search titles, and filter by user, type and period, across your whole history. The user filter lists only the people who can use your server now. Export what you found to CSV. Titles you delete from the server keep their poster and length, if PlexBoard saw them while they were there.
- **Statistics for any period.** The last week, month, 3 months, 6 months, year, or everything your server remembers, compared with the period before. Plays or watch time by type (TV, movies, music), the most active users, the platforms, the top shows, movies and artists, and a map of the hours of the week your server is busiest. History is cached in your browser, so later visits download only new plays.
- **A page for each user.** What they are watching now, what they played last, their devices, favourite titles and busiest hours, for any period.
- **Addresses you can keep.** Each tab, filtered history and user page has its own address, so reload, Back and bookmarks work.
- **Made for every screen.** Sidebar on desktop, bottom tab bar on phones, light and dark themes. Text meets WCAG AA contrast in both themes, and the keyboard shows where you are. Installable as an app (PWA) that opens offline and tells you when a new version is ready.
- **Keyboard shortcuts.** `1` to `4` switch tabs, `R` refreshes.

| Sessions                                                                                          | History                                                                      |
| ------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| ![Active sessions: direct play or transcode, progress and quality](docs/screenshots/sessions.png) | ![Watch history with users, dates and devices](docs/screenshots/history.png) |

| Statistics                                                                                                                  | A user's page                                                                               |
| --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| ![Statistics: activity by type, top users, busiest hours of the week, platforms and top titles](docs/screenshots/stats.png) | ![A user's page: activity, recent plays, devices and top titles](docs/screenshots/user.png) |

| Light theme                                                             |
| ----------------------------------------------------------------------- |
| ![The overview in the light theme](docs/screenshots/overview-light.png) |

<p align="center">
  <img src="docs/screenshots/phone-overview.png" width="30%" alt="Overview on a phone">
  <img src="docs/screenshots/phone-sessions.png" width="30%" alt="Sessions on a phone">
  <img src="docs/screenshots/phone-stats-light.png" width="30%" alt="Statistics on a phone, light theme">
</p>

## Privacy and security

This mattered to me from the start: PlexBoard has no server of its own. Your browser talks to plex.tv (to sign in and find your servers) and directly to your Plex server. Nothing else sees your data, me included.

- Your Plex token and server address stay in your browser's local storage. The token is sent in a request header, never in a page address, except for poster images and the live-updates websocket, which can't send headers.
- Your watch history, and small copies of the posters in it, are kept in your browser too, so that they load quickly and outlive deleted titles. Signing out leaves them there; clearing this site's data removes them.
- Everything that comes from Plex is shown as text, never as HTML. A strict Content-Security-Policy (`vercel.json`) blocks scripts from anywhere else.
- The copy I host at plexboard-app.vercel.app counts page views with [Vercel Web Analytics](https://vercel.com/docs/analytics/privacy-policy), which uses no cookies and sees no Plex data. A copy you host yourself counts nothing, unless you host it on Vercel and turn Web Analytics on.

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

You're welcome to run your own. PlexBoard is a static site: `npm run build` puts everything in `dist/`.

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

I kept the stack small on purpose: vanilla JavaScript (ES modules), [lit-html](https://lit.dev/docs/libraries/standalone-templates/), [Chart.js](https://www.chartjs.org/), [Vite](https://vitejs.dev/) and [vite-plugin-pwa](https://vite-pwa-org.netlify.app/), with the [Geist](https://vercel.com/font) font. Tests use [Vitest](https://vitest.dev/) and [Playwright](https://playwright.dev/).

[CONTRIBUTING.md](CONTRIBUTING.md) explains how the code is laid out, the rules that keep it safe, and how the tests run without a real Plex server. [CHANGELOG.md](CHANGELOG.md) lists what changed.

## Contributing

I'd love to hear from you. Bug reports and ideas are welcome in [Issues](https://github.com/radowing/PlexBoard/issues), and so are pull requests. I review each one myself and keep the final say on what gets merged, so for anything large, please open an issue first and we can talk it through. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE). You can use, copy, change and share PlexBoard, also commercially, as long as the copyright notice stays with it.

PlexBoard is my own independent project. It is not affiliated with, endorsed by or sponsored by Plex, Inc. "Plex" is a trademark of Plex, Inc. Platform names and logos shown in the statistics belong to their owners.
