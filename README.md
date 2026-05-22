# 🎬 PlexBoard

A sleek, responsive, and lightweight real-time dashboard for monitoring your Plex Media Server. PlexBoard is built as a pure client-side **Progressive Web App (PWA)** that runs directly in your browser without requiring a backend server.

🚀 **Live Demo**: [plexboard-app.vercel.app](https://plexboard-app.vercel.app/)

---

## ✨ Features

- **🔒 Secure & Client-Side**: All authentication tokens and Plex URL endpoints are saved locally in your browser's `localStorage` and never transmitted to third parties.
- **⚡ Official Plex Authentication**: Sign in securely using the official Plex PIN flow (Plex OAuth) or manually configure server details.
- **📡 Auto-Discovery**: Automatically scans and lists all Plex Media Servers associated with your account.
- **📊 Interactive Dashboard (Overview)**:
  - Live LAN and WAN bandwidth tracking using interactive line charts (via **Chart.js**).
  - Summary stats for active streams, transcode streams, total network bandwidth, and libraries.
  - A quick-view panel for currently playing media.
- **🎥 Active Sessions Monitor**:
  - View detailed information on concurrent streams (User, Device, Player client, IP, and connection type).
  - Real-time playback progress bar showing current time, remaining time, and play/pause status.
  - Granular stream routing specs (e.g., Direct Play, Direct Stream, or Transcode detailing video and audio codec conversions).
- **📚 Library Explorer**:
  - View all libraries (Movies, TV Shows, Music, etc.) on your server with item counts and visual charts.
- **📜 Playback History**:
  - View a paginated log of recently played media.
  - Filter history entries by specific user.
- **⚙️ Settings & Customization**:
  - Seamless **Dark & Light Mode** support adapting to your system preferences or toggled manually.
  - Configurable polling intervals (5s, 10s, 30s, or manual refresh) to optimize bandwidth.
  - Clean server connection status bar indicating online state and server version.
- **📱 PWA Ready**:
  - Installed as a standalone app on iOS, Android, macOS, or Windows.
  - Fully offline-cached app shell using a custom Service Worker.

---

## 🛠️ Technology Stack

- **Core**: Vanilla HTML5 and JavaScript (ES6+).
- **Styling**: Modern CSS variables, responsive Grid/Flexbox layouts, glassmorphism UI elements, and Geist/Inter typography.
- **Charts**: [Chart.js](https://www.chartjs.org/) for dynamic data visualization.
- **Service Worker**: Cache-first / stale-while-revalidate caching policy for static assets and CDNs, ensuring rapid load times.

---

## 🚀 Getting Started

### 1. Launch PlexBoard
You can use the live hosted version at **[plexboard-app.vercel.app](https://plexboard-app.vercel.app/)** directly, or run it locally using any simple web server:

**Using Python:**
```bash
python -m http.server 8000
```
Then open `http://localhost:8000` in your browser.

**Using Node (serve):**
```bash
npx serve .
```

### 2. Configure Plex Server CORS (Allowed Origins)
To allow your browser to fetch API data directly from your Plex Media Server, you **must** whitelist your PlexBoard origin in Plex settings to avoid CORS blockages:

1. Open your Plex Web App (`https://app.plex.tv` or your server's local URL).
2. Go to **Settings** > **Network** (ensure "Show Advanced" is enabled).
3. Scroll down to **Allowed Origins**.
4. Add the URL of your PlexBoard instance (e.g., `https://plexboard-app.vercel.app` if using the live demo, or `http://localhost:8000` for local run).
5. Click **Save Changes** at the bottom.

### 3. Log In & Enjoy
When you load PlexBoard for the first time, it will prompt you to connect:
- Click **Sign In with Plex** to authorize via the official Plex OAuth pop-up.
- Select your server from the list.
- Alternatively, toggle **Manual Configuration** and input your Plex Server IP/URL and API Token directly.

---

## 📂 Project Structure

```
├── index.html          # Main single-page application and UI layouts
├── sw.js               # Service worker handling asset caching and PWA support
├── manifest.json       # Web app manifest for PWA installability
├── icon-180.png        # Apple touch icon
├── icon-192.png        # PWA app icon (192x192)
├── icon-512.png        # PWA app icon (512x512)
├── icon-192-maskable.png  # PWA maskable icon (192x192)
└── icon-512-maskable.png  # PWA maskable icon (512x512)
```

---

## 📝 License

This project is open-source. Feel free to clone, customize, and share!
