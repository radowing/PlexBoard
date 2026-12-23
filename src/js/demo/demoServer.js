// ── DEMO SERVER ───────────────────────────────────────────────────────────────
// Stands in for a Plex Media Server and plex.tv while the demo runs. http.js
// sends its requests here instead of the network, and asks here for image
// URLs, so the rest of the app doesn't know the difference.
//
// Loaded on demand (import()) only when the page is opened with ?demo, so it
// costs nothing otherwise. Nothing here touches the network or storage.

import {
  ACCOUNTS,
  DEMO_OWNER_NAME,
  DEMO_SERVER,
  DEVICES,
  LIBRARIES,
  artworkFor,
  buildHistory,
  buildRecentlyAdded,
  buildSessions,
  lookupMetadata,
  plexTvUsersXml,
} from './demoData.js';

/** The demo server's address. `.invalid` can never resolve to a real host. */
export const DEMO_URL = 'https://demo.plexboard.invalid';

/** How long each answer takes, so loading states show briefly as they would. */
const LATENCY_MS = 120;

/** @type {object[]|null} Built on first use, then kept for the visit. */
let history = null;

/** Sessions stopped from the page: they stay away until a reload. */
const stopped = new Set();
const runningSessions = (timeMs) => buildSessions(timeMs).filter((s) => !stopped.has(s.Session.id));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const container = (fields) => json({ MediaContainer: fields });

const notFound = () => json({ error: 'Not found' }, 404);

/** Answers for plex.tv. */
function plexTv(path) {
  if (path === '/api/v2/user') return json({ friendly_name: DEMO_OWNER_NAME, username: 'alex' });
  if (path === '/api/users' || path === '/api/home/users') {
    return new Response(plexTvUsersXml(), { headers: { 'Content-Type': 'application/xml' } });
  }
  return notFound();
}

/** Answers for the Plex Media Server. */
function mediaServer(path, query) {
  if (path === '/' || path === '/identity') return container({ ...DEMO_SERVER });

  if (path === '/status/sessions') {
    const sessions = runningSessions(Date.now());
    return container({ size: sessions.length, Metadata: sessions });
  }

  if (path === '/status/sessions/terminate') {
    stopped.add(query.get('sessionId'));
    return json({});
  }

  if (path === '/status/sessions/history/all') {
    history ??= buildHistory(Math.floor(Date.now() / 1000));
    const start = parseInt(query.get('X-Plex-Container-Start') || '0', 10);
    const size = parseInt(query.get('X-Plex-Container-Size') || '50', 10);
    const accountID = query.get('accountID');
    const rows = accountID ? history.filter((r) => String(r.accountID) === accountID) : history;
    const page = rows.slice(start, start + size);
    return container({ size: page.length, totalSize: rows.length, offset: start, Metadata: page });
  }

  if (path === '/library/recentlyAdded') {
    const items = buildRecentlyAdded(Math.floor(Date.now() / 1000));
    return container({ size: items.length, totalSize: items.length, Metadata: items });
  }

  if (path === '/library/sections') {
    const scannedAt = Math.floor(Date.now() / 1000) - 2 * 3600;
    return container({
      size: LIBRARIES.length,
      Directory: LIBRARIES.map(({ key, title, type }) => ({ key, title, type, scannedAt })),
    });
  }

  let m = path.match(/^\/library\/sections\/([^/]+)\/(all|refresh)$/);
  if (m) {
    const lib = LIBRARIES.find((l) => l.key === m[1]);
    if (!lib) return notFound();
    if (m[2] === 'refresh') return json({});
    return container({ size: 0, totalSize: lib.count, Metadata: [] });
  }

  m = path.match(/^\/library\/metadata\/([^/]+)$/);
  if (m) {
    // One item, or several separated by commas: those that exist.
    const items = m[1].split(',').map((key) => lookupMetadata(decodeURIComponent(key)));
    const found = items.filter(Boolean);
    return found.length > 0 ? container({ size: found.length, Metadata: found }) : notFound();
  }

  if (path === '/accounts') return container({ size: ACCOUNTS.length, Account: ACCOUNTS });
  if (path === '/devices') return container({ size: DEVICES.length, Device: DEVICES });

  return notFound();
}

/**
 * Answer a request the way Plex would. Same signature as fetch().
 * @param {string} url
 * @returns {Promise<Response>}
 */
export async function demoFetch(url) {
  await sleep(LATENCY_MS);
  const { hostname, pathname, searchParams } = new URL(url);
  return hostname === 'plex.tv' ? plexTv(pathname) : mediaServer(pathname, searchParams);
}

/**
 * What the demo's streams used at a moment, by LAN and WAN.
 * @param {number} timeMs - Epoch milliseconds.
 * @returns {{ time: number, lanKbps: number, wanKbps: number }}
 */
export function demoBandwidthAt(timeMs) {
  let lanKbps = 0;
  let wanKbps = 0;
  for (const s of runningSessions(timeMs)) {
    if (s.Session.location === 'lan') lanKbps += s.Session.bandwidth;
    else wanKbps += s.Session.bandwidth;
  }
  return { time: timeMs, lanKbps, wanKbps };
}

// ── Artwork ───────────────────────────────────────────────────────────────────
// Posters are drawn as SVG, so the demo ships no images and needs no host.
// The Content-Security-Policy allows data: images; an SVG shown through <img>
// can't run scripts.

/** Escape text for SVG. */
const xml = (s) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** Break a title into lines of about `max` characters. */
function wrap(text, max) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && (line + ' ' + word).length > max) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

const FONT = 'Helvetica Neue, Helvetica, Arial, sans-serif';

/**
 * An SVG poster: a sky, a low sun and hills, in colours from `hue`.
 * @param {{ hue: number, title: string, square: boolean }} art
 * @param {boolean} withTitle - Leave the title out of tiny thumbnails.
 * @param {boolean} wide - A landscape thumbnail instead of a 2:3 poster.
 */
function posterSvg({ hue, title, square }, withTitle, wide) {
  const w = 200;
  const h = wide ? 120 : square ? 200 : 300;
  const sky1 = `hsl(${hue} 45% 30%)`;
  const sky2 = `hsl(${(hue + 25) % 360} 55% 9%)`;
  const sun = `hsl(${(hue + 40) % 360} 85% 68%)`;
  const hill1 = `hsl(${hue} 35% 16%)`;
  const hill2 = `hsl(${hue} 30% 9%)`;
  const horizon = h * 0.62;

  let art;
  if (square) {
    // Album cover: rings around a centre.
    const cx = w / 2;
    const cy = h * 0.42;
    art = [70, 54, 38, 22]
      .map(
        (r, i) =>
          `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${sun}" stroke-opacity="${0.25 + i * 0.2}" stroke-width="3"/>`,
      )
      .join('');
  } else {
    art =
      `<circle cx="${w * 0.64}" cy="${horizon - 18}" r="${h * 0.17}" fill="${sun}" opacity="0.9"/>` +
      `<path d="M0 ${horizon} Q ${w * 0.3} ${horizon - 40} ${w * 0.55} ${horizon - 6} T ${w} ${horizon - 22} V ${h} H 0 Z" fill="${hill1}"/>` +
      `<path d="M0 ${horizon + 26} Q ${w * 0.4} ${horizon + 2} ${w} ${horizon + 30} V ${h} H 0 Z" fill="${hill2}"/>`;
  }

  let text = '';
  if (withTitle) {
    const lines = wrap(title.toUpperCase(), 13);
    const size = 17;
    const bottom = h - 22;
    text = lines
      .map(
        (line, i) =>
          `<text x="${w / 2}" y="${bottom - (lines.length - 1 - i) * (size + 4)}" text-anchor="middle" font-family="${FONT}" font-size="${size}" font-weight="700" letter-spacing="2" fill="#fff" fill-opacity="0.92">${xml(line)}</text>`,
      )
      .join('');
  }

  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky1}"/><stop offset="1" stop-color="${sky2}"/></linearGradient></defs>` +
    `<rect width="${w}" height="${h}" fill="url(#g)"/>${art}${text}</svg>`
  );
}

/**
 * Image URL for a demo item, in place of the server's /photo/:/transcode.
 * Returns '' for anything without artwork, so the page shows its placeholder.
 * @param {string} _path
 * @param {Record<string, string|number>} [params] - `url` is the item's thumb path.
 */
export function demoImageUrl(_path, params = {}) {
  const avatar = /^\/demo\/avatar\/(\d+)$/.exec(String(params.url || ''));
  if (avatar) return svgUrl(avatarSvg(Number(avatar[1])));
  const art = artworkFor(String(params.url || ''));
  if (!art) return '';
  const wide = Number(params.width) > Number(params.height);
  // Titles only on film and show posters: album covers are cropped to fit.
  return svgUrl(posterSvg(art, !wide && !art.square, wide));
}

const svgUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** A profile picture: head and shoulders, in colours of the account's own. */
function avatarSvg(id) {
  const hue = (id * 137) % 360;
  const skin = ['#f2c9a5', '#d9a07a', '#b97a56', '#8d5a3b'][id % 4];
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">` +
    `<rect width="64" height="64" fill="hsl(${hue} 55% 72%)"/>` +
    `<circle cx="32" cy="24" r="15" fill="hsl(${(hue + 200) % 360} 30% 22%)"/>` +
    `<path d="M10 64c0-14 10-20 22-20s22 6 22 20z" fill="hsl(${(hue + 160) % 360} 50% 40%)"/>` +
    `<path d="M27 36h10v10a5 5 0 0 1-10 0z" fill="${skin}"/>` +
    `<ellipse cx="32" cy="29" rx="11" ry="13" fill="${skin}"/></svg>`
  );
}
