# Changelog

What changed in PlexBoard, newest first. The hosted app at [plexboard-app.vercel.app](https://plexboard-app.vercel.app/) always runs the latest version from `main`.

## Unreleased

- **History keeps itself up to date.** A play that ends shows up a few seconds later, also after the app was in the background or its live connection dropped. The list on screen stays where it is meanwhile. It costs little: PlexBoard asks for the newest play only, and loads the rest when that has changed.
- **The logo greets you** while PlexBoard opens: its light breathes gently until the server answers, instead of empty cards with dashes. It never adds a wait, and gives way after 3 seconds if the server is slow.
- **A thin gold line slides to the open tab,** the same on phones and in the sidebar. The tabs have larger names and icons.
- **Fixed:** in the light theme, the app opened black for a moment.
- **Fixed:** on phones, the name of the open tab could turn white next to its gold icon.
- For contributors: the source is sorted into folders (`plex`, `data`, `ui`, `demo`), and `npm run screenshots` takes the README's screenshots.
- **Every tab has an address:** `/#history`, `/#stats?range=year`, `/#history?user=2&type=movie`. Reloading stays where you were, Back goes back, and a page can be bookmarked with its filters or time range.
- **A page for each user:** their plays, watch time, share, devices, busiest hours, top titles and recent plays, for any period, and what they are watching now. Open it from a name in Stats, in History or in the details of a session.
- **Fixed:** a user's page could lose its "Last play" line and keep old numbers when a play ended while it was open.
- **Colour only where it says something:** gold is the first colour, for TV in the activity chart and for everything that needs only one. Movies are blue and music is pink. Direct Stream has a grey dot.
- On the session cards, the devices line up with each other and with the titles, however long the names before them are, behind a thin line. The posters are a little larger.
- **Every library has its own colour,** also when several hold the same type.
- **Overview redesign:** it fills the screen, with nothing shown twice, and phones get every number too.
  - **Today:** plays, watch time and users since midnight, each compared with yesterday until the same time of day. They replace the library count and the server version, which are in the Libraries card and the top bar.
  - **Active streams** lists all of them, not just three, with progress, how each is delivered and when it ends. Tap one for its details.
  - **Bandwidth** stacks LAN and WAN, so the top edge is the total. The current value is large, and hovering shows any moment of the last two minutes. The newest point is always at the right edge.
  - **Recently added:** posters of the newest movies, shows and albums. Several seasons of a show share one poster.
  - **Libraries** are one card, in the colours of Stats.
- **Deleted titles keep their poster and length.** PlexBoard stores a small copy of the poster, and the length, of what people play while the server still has it, for as long as this browser keeps its data.
- **Closer estimates** for titles deleted before that: an episode counts as long as the others of its show, a film as the average of the films played, instead of a fixed length for every one. History shows the show's poster when only the episode is gone.
- Tap or hover the server's name for its full name and version, also on phones.
- **Fixed:** the position and progress bar of a stream jumped back and forth by several seconds with players that report their position every 10 seconds or so. They also stand still while a stream buffers.
- **Fixed:** opening History could forget the known length of a title that had been deleted.
- **Fixed:** signing out and in to another server kept the old server's libraries and bandwidth on the Overview.
- **Fixed:** "Scan All Libraries" says so when Plex refuses the scan.
- **Sessions say how each stream is delivered:** direct play, direct stream or transcode, and what is converted to what (`4K → 720p`, `HEVC → H264`), compared with the file on the server. Each card also says when the stream will end and whether it is local or remote.
- Session cards are compact and equally tall on every screen.
- **Session details:** tap a card for video, audio, subtitles, who does the converting, the player and the connection. The dialog leads to the user's history and page.
- **Stop a stream** from its details, with a message for the person watching. It asks first. Plex allows this to the server's owner, with a Plex Pass.
- **Fixed:** profile pictures of Plex Home profiles, which only the Home's own list on plex.tv has.
- **Fixed:** scrolling in one tab moved the others too. Each tab keeps its own position.
- **History on phones:** each play is a card that fits the screen, with its poster, time and device. No more scrolling sideways.
- **History filters:** search titles, and filter by type and period as well as by user. The search covers the whole history, ignores accents, and works on the plays kept in the browser.
- History is grouped by day, says how many plays there are and how many pages, and shows upright posters.
- Shows, movies and artists in Stats open their plays in History.
- Profile pictures in Stats and History, with the initial where there is none.
- **New tooltips** in Stats: a day's plays and time split by type, how busy an hour is, and the share of each user and title. They work with a tap and with the keyboard too.
- CSV export holds every play the filters leave. It used to hold only the 20 on screen.
- **Fixed:** signing out clears the Stats, so another server's numbers don't show up after the next sign-in.
- **Stats time range:** pick a week, a month, 3 months, 6 months, a year or all time. Long ranges are charted per week or per month, and the choice is remembered. The first visit to a longer range downloads the older plays; after that they come from the browser's cache.
- **Stats redesign:** more on the page in less space, on every screen size.
  - New: the most active users, each number compared with the period before, and a map of weekday by hour in place of the single row of hours.
  - One activity chart, split into TV, movies and music, that switches between plays and watch time. It replaces two charts and the content type ring.
  - Shows, movies and artists have a list each, so shows no longer crowd out the rest. Platforms are a list with bars instead of a ring.
  - Chart colours that stay apart with colour blindness, in both themes.
- **Fixed:** anything shorter than 100 seconds (a short track, a trailer) counted a thousand times too long, up to 27 hours a play, in Stats, History and the CSV export. Lengths stored in the browser are fetched again once.
- Stats say how much of the watch time is estimated: titles deleted from the server count with a typical length.
- Stats count whole calendar days, today included, so the charts add up to the totals. Before, the 30 days began at the current time of day and the first few hours were in the totals but on no bar.
- Stats ask Plex for title lengths in groups of 50 instead of one by one, and no longer again after every reload.
- The demo has two years of history.
- **Fixed:** the bottom navigation bar no longer hides the end of a tab (installed app on Android) or leaves a gap above itself (iPhone). One layout now works the same on every device.
- **Fixed:** the page keeps clear of the status bar on very small phones and tablets, and of the notch when a phone is held sideways.

## Open-source release - December 2026

- **Demo:** "Try the demo" on the sign-in screen, or [`/?demo`](https://plexboard-app.vercel.app/?demo), shows the whole app with made-up data, without a Plex account. Nothing leaves the page, and a stored sign-in is left alone.
- **Fixed:** the refresh ring and the bandwidth chart move together again: one chart point per 2-second refresh, also while live updates are on.
- **Fixed:** text contrast meets WCAG AA (4.5:1) in both themes, checked by an automated test. The light theme had the weakest spots: faint labels, gold links and badges, and white text on the gold sign-in button.
- README with screenshots, CONTRIBUTING, SECURITY, issue templates and code owners.

## Foundation - December 2026 ([#4](https://github.com/radowing/PlexBoard/pull/4))

- Live updates from Plex's notification websocket: a play that starts, pauses or stops shows up within a second.
- Stats history cached in the browser (IndexedDB): later visits download only new plays. The numbers are worked out in a background thread.
- Installable app with Workbox: opens offline, and offers to reload when a new version is ready.
- Security headers, including a Content-Security-Policy that allows no outside scripts.
- History user filter lists only the people who can use the server now.
- Rendering with lit-html; one HTTP client for every request (token in a header, timeouts, retries).
- Chart.js and the Geist font bundled instead of loaded from CDNs.
- Tooling: ESLint, Prettier, Vitest unit tests, Playwright end-to-end tests against a mock Plex server, GitHub Actions.
- Fixed: the server picker, sign-in progress and several warnings never appeared; the Stats platform chart could vanish; the CSV file name used the UTC date.

## Security, accessibility and bug fixes - December 2026 ([#2](https://github.com/radowing/PlexBoard/pull/2))

- Fixed: text from Plex could run as HTML, and so read the Plex token. Everything from Plex is now shown as text.
- CSV export can't be used to run spreadsheet formulas.
- Connection help shows this page's exact address, instead of suggesting `*` or CORS-disabling extensions.
- Visible keyboard focus everywhere; pinch-zoom allowed.
- Stats count days in local time, not UTC; resolution badge shows `4K` / `SD`.
- History user filter runs on the server and covers the whole history.
- Session polls never overlap; each browser gets its own Plex client identifier; a 401 signs out instead of reloading forever.

## First versions - June to September 2026

- Overview, Sessions, History and Stats tabs; Plex PIN sign-in with server discovery; light and dark themes; installable PWA.
- Moved to Vite and ES modules.
