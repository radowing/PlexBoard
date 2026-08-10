# 🎬 PlexBoard

A sleek, responsive, and lightweight real-time dashboard for monitoring your Plex Media Server. PlexBoard is built as a pure client-side **Progressive Web App (PWA)** that runs directly in your browser without requiring a backend server.

🚀 **Live Demo**: [plexboard-app.vercel.app](https://plexboard-app.vercel.app/)

---

## ✨ Features

- **🔒 Secure & Client-Side**: All authentication tokens and Plex URL endpoints are saved locally in your browser's `localStorage` and never transmitted to third parties.
- **⚡ Official Plex Authentication**: Sign in securely using the official Plex PIN flow (Plex OAuth).
- **📡 Auto-Discovery**: Automatically scans and lists all Plex Media Servers associated with your account.
- **📊 Interactive Dashboard (Overview)**:
  - Live LAN and WAN bandwidth tracking using interactive line charts (via **Chart.js**).
  - Summary stats for active streams, transcode streams, total network bandwidth, and libraries.
  - Quick-view panel for currently playing media.
- **🎥 Active Sessions Monitor**:
  - View detailed information on concurrent streams (User, Device, Player client, IP, and connection type).
  - Real-time playback progress bar showing current time, remaining time, and play/pause status with **live progress interpolation** for smooth sub-second updates between API polls.
  - Granular stream routing specs (e.g., Direct Play, Direct Stream, or Transcode detailing video and audio codec conversions).
- **📈 Analytics & Stats (Last 30 Days)**:
  - **KPI Summary Strip**: Instantly view total plays, total watch time, unique users, unique titles, and average daily plays.
  - **Interactive Charts**:
    - *Plays Over Time*: Bar chart tracking daily play frequencies.
    - *Playback Method & Content Type*: Doughnut charts highlighting direct vs. transcode playback and media categories (Movies, TV Episodes, Music, etc.).
    - *Daily Watch Time Trend*: Smooth line chart illustrating cumulative daily watch hours.
    - *Platform Breakdown*: Platform breakdown chart (Web, iOS, Android, Plex Web, Apple TV, etc.).
  - **Peak Hours Heatmap**: 24-hour play frequency grid using color intensity interpolation to pinpoint peak usage hours.
  - **Top Played Titles**: Leaderboard aggregating plays by title.
  - **Theme-Aware**: Charts dynamically update color palettes to match Light/Dark mode changes.
- **📚 Library Explorer**:
  - View all libraries (Movies, TV Shows, Music, etc.) on your server with item counts and visual composition charts.
- **📜 Playback History**:
  - View a paginated log of recently played media.
  - Filter history entries by specific user.
  - **CSV Export**: Export the current page or filtered watch history as a CSV spreadsheet.
- **⚙️ Settings & Customization**:
  - Seamless **Dark & Light Mode** support adapting to your system preferences or toggled manually.
  - **Keyboard Shortcuts**: Swiftly navigate between tabs using keyboard hotkeys `1`–`6` (1: Overview, 2: Sessions, 3: Libraries, 4: History, 5: Stats, 6: Settings) or trigger manual refresh with `R`.

---

## 🛠️ Technology Stack

- **Core**: Vanilla HTML5, JavaScript (ES6+), and CSS.
- **Build Tool**: [Vite](https://vitejs.dev/) for fast and optimized builds.
- **Styling**: Modern CSS variables, responsive layouts, glassmorphism UI elements, and Geist/Inter typography.
- **Charts**: [Chart.js](https://www.chartjs.org/) for dynamic data visualization.
- **PWA**: Custom Service Worker with Network-First caching strategy.

---

## 🚀 Getting Started

### 1. Prerequisites
Ensure you have [Node.js](https://nodejs.org/) installed on your machine.

### 2. Installation and Running Locally

Clone the repository and install dependencies:

```bash
npm install
```

Start the development server:

```bash
npm run dev
```

Then open `http://localhost:5173` in your browser.

To build for production:

```bash
npm run build
```

### 3. Configure Plex Server CORS (Allowed Origins)
To allow your browser to fetch API data directly from your Plex Media Server, you **must** whitelist your PlexBoard origin in Plex settings to avoid CORS blockages:

1. Open your Plex Web App (`https://app.plex.tv` or your server's local URL).
2. Go to **Settings** > **Network** (ensure "Show Advanced" is enabled).
3. Scroll down to **Allowed Origins**.
4. Add the URL of your PlexBoard instance (e.g., `http://localhost:5173` for local run).
5. Click **Save Changes** at the bottom.

### 4. Log In & Enjoy
When you load PlexBoard for the first time, it will prompt you to connect:
- Click **Sign In with Plex** to authorize via the official Plex OAuth pop-up.
- Select your server from the list and connect!

---

## 📂 Project Structure

```
├── index.html          # Main single-page application and UI layouts
├── package.json        # Project metadata and dependencies
├── vite.config.js      # Vite configuration
├── src/
│   ├── css/            # Stylesheets
│   │   └── style.css
│   └── js/             # Application logic
│       ├── main.js     # Application entrypoint
│       ├── state.js    # Global application state
│       ├── api.js      # Plex API fetch logic
│       ├── auth.js     # Plex authentication & connection
│       ├── utils.js    # Utility functions
│       └── ui/         # Modular UI tabs and core DOM logic
│           ├── core.js
│           ├── overview.js
│           ├── sessions.js
│           ├── history.js
│           ├── stats.js
│           └── libraries.js
├── public/             # Static assets (icons, manifest)
│   ├── manifest.json   # Web app manifest for PWA installability
│   └── icons/          # PWA app icons
```

---

## 📝 License

This project is open-source. Feel free to clone, customize, and share!
