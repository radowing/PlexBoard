# 🎬 PlexBoard

A sleek, responsive, and lightweight real-time dashboard for monitoring your Plex Media Server. PlexBoard is a pure client-side **Progressive Web App (PWA)** that runs directly in your browser - no backend, no server, no fuss.

🚀 **Live App**: [plexboard-app.vercel.app](https://plexboard-app.vercel.app/)

---

## ✨ Features

- **🔒 Secure & Client-Side**: All tokens and server URLs are stored locally in your browser's `localStorage` and never sent to any third party.
- **⚡ Official Plex Authentication**: Sign in securely using the official Plex PIN/OAuth flow.
- **📡 Auto-Discovery**: Automatically discovers all Plex Media Servers linked to your account after sign-in.

### 📊 Overview

- Live **LAN & WAN bandwidth** tracking via interactive line charts (Chart.js).
- KPI cards for active streams, transcoding sessions, library count, and server version.
- **Active Streams quick-view** panel with a "View All" shortcut.
- **Library Composition** bar showing the breakdown of your media types at a glance.
- **All Libraries** summary card with total item count and a **Scan All Libraries** trigger.

### 🎥 Sessions

- View all concurrent active streams with rich detail: user, device, player client, IP, and connection type.
- **Real-time playback progress bar** with live sub-second interpolation between API polls.
- Granular stream routing info: Direct Play, Direct Stream, or Transcode (with codec conversion details).

### 📜 History

- Paginated log of recently played media with thumbnails.
- **Filter by user** - filtering happens on the server, so it covers your whole history, not just the page on screen. Every account on the server is listed.
- **CSV Export** - download the history page on screen as a spreadsheet.

### 📈 Statistics _(Last 30 Days)_

- **KPI Strip**: total plays, total watch time, unique users, unique titles, and average daily plays.
- **Interactive Charts**:
  - _Plays Over Time_ - bar chart of daily play counts.
  - _Content Type_ - doughnut chart with custom media SVG icons.
  - _Daily Watch Time Trend_ - smooth line chart of cumulative daily hours.
  - _Platform Breakdown_ - doughnut chart featuring official device and OS logos.
- **Peak Hours Heatmap** - 24-hour grid with color-intensity interpolation to identify peak usage.
- **Top 10 Most Played Titles** - ranked leaderboard by play count, enriched with media type icons.
- Charts automatically re-theme when switching between Light and Dark mode.

### ⚙️ General

- **Dark & Light Mode** - follows system preference or toggle manually.
- **Keyboard Shortcuts**: Press `1`–`4` to jump between tabs (Overview, Sessions, History, Stats), or `R` to manually refresh. Every control can be reached with `Tab` and shows a focus ring.
- **Installable PWA** - add to your home screen on mobile or desktop.

---

## 🛠️ Tech Stack

| Layer   | Technology                            |
| ------- | ------------------------------------- |
| Core    | Vanilla HTML5, JavaScript (ES6+), CSS |
| Build   | [Vite](https://vitejs.dev/)           |
| Charts  | [Chart.js](https://www.chartjs.org/)  |
| Fonts   | Geist / Inter                         |
| PWA     | Custom Service Worker (Network-First) |
| Hosting | [Vercel](https://vercel.com/)         |
| Tests   | Vitest, Playwright, ESLint, Prettier  |

---

## 🚀 Getting Started

### Prerequisites

Make sure you have [Node.js](https://nodejs.org/) installed.

### Install & Run Locally

```bash
npm install
npm run dev
```

Open `http://localhost:5173` in your browser.

### Build for Production

```bash
npm run build
```

### Checks and Tests

```bash
npm run check      # ESLint, Prettier check, unit tests, build
npm run test:e2e   # Playwright against a mock Plex server (run `npx playwright install chromium` once)
npm run mock       # just the mock Plex server, on http://127.0.0.1:32400
```

GitHub Actions runs these on every pull request. See [docs/ROADMAP.md](./docs/ROADMAP.md#testing-without-a-plex-server) for how the mock server works.

### Configure Plex CORS (Required)

PlexBoard fetches data directly from your Plex server in the browser. You **must** whitelist your PlexBoard origin in Plex to avoid CORS errors:

1. Open Plex Web App → **Settings** → **Network** (enable "Show Advanced").
2. Find **Allowed Origins**.
3. Add your PlexBoard URL (e.g. `https://plexboard-app.vercel.app` or `http://localhost:5173`). Add only that address: don't use `*`, and don't install browser extensions that turn off CORS.
4. Click **Save Changes**.

### Log In & Connect

1. Click **Sign in with Plex** - an OAuth popup will open.
2. Authorize PlexBoard.
3. Select your server from the discovered list and hit **Connect**.

---

## 📂 Project Structure

```
├── index.html            # Single-page app shell & all UI layouts
├── CLAUDE.md             # Notes for Claude Code sessions (conventions, safety rules)
├── docs/
│   └── ROADMAP.md        # Upgrade plan and progress
├── package.json
├── vite.config.js
├── vitest.config.js / playwright.config.js / eslint.config.js
├── .github/workflows/
│   └── ci.yml            # Lint, unit, build and e2e checks
├── tests/
│   ├── unit/             # Vitest unit tests
│   ├── e2e/              # Playwright end-to-end tests
│   └── mock-plex/        # Fake Plex Media Server used by the tests
├── src/
│   ├── css/
│   │   └── style.css     # All styles & CSS variables
│   └── js/
│       ├── main.js       # App entrypoint, event wiring, keyboard shortcuts
│       ├── state.js      # Global reactive state
│       ├── api.js        # Plex API calls
│       ├── auth.js       # Plex OAuth flow & setup modal
│       ├── clientId.js   # Per-browser X-Plex-Client-Identifier
│       ├── connection.js # Server discovery, testing, & auto-connect
│       ├── timers.js     # Polling interval and SVG countdown ring
│       ├── utils.js      # Shared utility functions
│       ├── statsAggregate.js # Pure Stats aggregation (unit-tested)
│       └── ui/           # Modular tab and component renderers
│           ├── core.js       # DOM cache, tab switching, theme
│           ├── overview.js   # Overview tab (bandwidth, live stats)
│           ├── sessions.js   # Sessions tab & progress interpolation
│           ├── history.js    # History tab
│           ├── stats.js      # Statistics tab data aggregation
│           ├── charts.js     # Chart.js rendering & heatmap
│           └── libraries.js  # Libraries composition & scanning
├── public/
│   ├── manifest.json     # PWA manifest
│   └── icons/            # PWA app icons
```

---

## 🗺️ Roadmap

PlexBoard is being upgraded in phases: security and bug fixes first, then tooling and performance, then new features. See [docs/ROADMAP.md](./docs/ROADMAP.md) for what's done and what's next.

---

## 📝 License

MIT - see [LICENSE](./LICENSE) for details.
