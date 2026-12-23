// ── DEMO DATA ─────────────────────────────────────────────────────────────────
// Made-up data for the demo (open the app with ?demo). Every title, person and
// device here is invented. The shapes follow what a Plex Media Server returns,
// so the app runs unchanged on top of it (see demoServer.js).
//
// Pure: no DOM, no network, no shared state. The same `now` gives the same
// data, so the history looks the same on every visit and in the tests.

/** The demo server's machineIdentifier. */
export const DEMO_MACHINE_ID = 'plexboard-demo';

export const DEMO_SERVER = {
  friendlyName: 'Demo Server',
  version: '1.41.3.9314',
  machineIdentifier: DEMO_MACHINE_ID,
};

/** The owner's plex.tv display name (account 1). */
export const DEMO_OWNER_NAME = 'Alex';

/** Server accounts. 0 is how Plex reports the owner in some rows. */
/** Nikos and Theo have no picture, so their initial shows. */
export const ACCOUNTS = [
  { id: 0, name: '' },
  { id: 1, name: 'alex', thumb: '/demo/avatar/1' },
  { id: 2, name: 'maria', thumb: '/demo/avatar/2' },
  { id: 3, name: 'nikos' },
  { id: 4, name: 'sam', thumb: '/demo/avatar/4' },
  { id: 5, name: 'jules', thumb: '/demo/avatar/5' },
  // Theo watched here but no longer has access: left out of the History filter.
  { id: 6, name: 'theo' },
];

/** Accounts plex.tv lists as able to use the server now (the owner is implied). */
export const CURRENT_SHARED_ACCOUNTS = [2, 3, 4, 5];

export const DEVICES = [
  { id: 11, name: 'Living Room TV', platform: 'tizen', product: 'Plex for Samsung' },
  { id: 12, name: 'Bedroom Apple TV', platform: 'tvOS', product: 'Plex for Apple TV' },
  { id: 13, name: "Maria's iPhone", platform: 'iOS', product: 'Plex for iOS' },
  { id: 14, name: "Nikos's Pixel", platform: 'Android', product: 'Plexamp' },
  { id: 15, name: 'Office PC', platform: 'Windows', product: 'Plex for Windows' },
  { id: 16, name: 'Fire TV Stick', platform: 'firetv', product: 'Plex for Fire TV' },
  { id: 17, name: 'MacBook Air', platform: 'macOS', product: 'Plex Web' },
  { id: 18, name: 'Roku Express', platform: 'roku', product: 'Plex for Roku' },
  { id: 19, name: 'Chromecast', platform: 'chromecast', product: 'Plex for Chromecast' },
];

export const LIBRARIES = [
  { key: '1', title: 'Movies', type: 'movie', count: 1248 },
  { key: '2', title: 'TV Shows', type: 'show', count: 186 },
  { key: '3', title: 'Music', type: 'artist', count: 3412 },
  { key: '4', title: 'Documentaries', type: 'movie', count: 97 },
];

// ── Catalogue ─────────────────────────────────────────────────────────────────
// `hue` picks the colours of the generated poster (demoServer.js).

const MIN = 60_000;

export const MOVIES = [
  { key: 'demo-m1', title: 'Glass Harbor', year: 2021, duration: 128 * MIN, hue: 200 },
  { key: 'demo-m2', title: 'Northbound', year: 2019, duration: 112 * MIN, hue: 25 },
  { key: 'demo-m3', title: 'The Quiet Orchard', year: 2016, duration: 104 * MIN, hue: 95 },
  { key: 'demo-m4', title: 'Paper Satellites', year: 2023, duration: 97 * MIN, hue: 265 },
  { key: 'demo-m5', title: 'Midnight Cartographer', year: 2018, duration: 141 * MIN, hue: 230 },
  { key: 'demo-m6', title: 'Salt & Ember', year: 2022, duration: 118 * MIN, hue: 8 },
  { key: 'demo-m7', title: 'Copper Sky', year: 2014, duration: 109 * MIN, hue: 32 },
  { key: 'demo-m8', title: 'Undertow Season', year: 2020, duration: 123 * MIN, hue: 185 },
  { key: 'demo-m9', title: 'The Ninth Lantern', year: 2017, duration: 135 * MIN, hue: 45 },
  { key: 'demo-m10', title: 'Kingfisher Road', year: 2024, duration: 101 * MIN, hue: 160 },
  { key: 'demo-m11', title: 'Static Bloom', year: 2022, duration: 94 * MIN, hue: 320 },
  { key: 'demo-m12', title: 'Atlas of Small Things', year: 2015, duration: 89 * MIN, hue: 130 },
];

export const SHOWS = [
  { key: 'demo-s1', title: 'Night Shift Diaries', seasons: 3, duration: 44 * MIN, hue: 250 },
  { key: 'demo-s2', title: 'The Cartographers', seasons: 2, duration: 52 * MIN, hue: 40 },
  { key: 'demo-s3', title: 'Orbit Street', seasons: 5, duration: 23 * MIN, hue: 290 },
  { key: 'demo-s4', title: 'Brass Valley', seasons: 2, duration: 58 * MIN, hue: 20 },
  { key: 'demo-s5', title: 'Field Notes', seasons: 4, duration: 31 * MIN, hue: 110 },
  { key: 'demo-s6', title: 'Signal & Noise', seasons: 1, duration: 47 * MIN, hue: 210 },
];

const EPISODE_TITLES = [
  'First Light',
  'The Crossing',
  'Low Tide',
  'Small Hours',
  'Fault Lines',
  'Homecoming',
  'Open Water',
  'The Long Shift',
  'Northern Lights',
  'Paper Trail',
  'Dead Reckoning',
  'Last Call',
];

export const ALBUMS = [
  {
    key: 'demo-a1',
    artist: 'Lumen Drift',
    title: 'Glasshouse',
    hue: 175,
    tracks: [
      ['Afterglow', 224],
      ['Slow Satellites', 251],
      ['Glasshouse', 198],
      ['Paper Moon', 237],
      ['Undertow', 276],
    ],
  },
  {
    key: 'demo-a2',
    artist: 'Velvet Static',
    title: 'Northern Lines',
    hue: 335,
    tracks: [
      ['Northern Lines', 213],
      ['Night Bus', 189],
      ['Halogen', 242],
      ['Field Recording', 301],
    ],
  },
  {
    key: 'demo-a3',
    artist: 'Harbor & Pine',
    title: 'Tidewater',
    hue: 60,
    tracks: [
      ['Tidewater', 233],
      ['Lanterns', 205],
      ['Driftwood', 264],
      ['Kingfisher', 219],
    ],
  },
];

// ── Lookups ───────────────────────────────────────────────────────────────────

const thumbOf = (key) => `/library/metadata/${key}/thumb`;
const pad2 = (n) => String(n).padStart(2, '0');

/** An episode of a show: deterministic title and key for a season and number. */
function episodeOf(show, season, index) {
  return {
    ratingKey: `${show.key}-${season}-${pad2(index)}`,
    title: EPISODE_TITLES[(season * 7 + index) % EPISODE_TITLES.length],
    parentIndex: season,
    index,
  };
}

/** A track of an album, by position. */
function trackOf(album, n) {
  const [title, seconds] = album.tracks[n];
  return { ratingKey: `${album.key}-${n + 1}`, title, duration: seconds * 1000 };
}

/**
 * Hue of the item that a thumb path or rating key belongs to, for posters.
 * @param {string} keyOrPath - e.g. '/library/metadata/demo-m3/thumb'
 * @returns {{ hue: number, title: string, square: boolean }|null}
 */
export function artworkFor(keyOrPath) {
  const match = /demo-[msa]\d+/.exec(keyOrPath || '');
  if (!match) return null;
  const key = match[0];
  const movie = MOVIES.find((m) => m.key === key);
  if (movie) return { hue: movie.hue, title: movie.title, square: false };
  const show = SHOWS.find((s) => s.key === key);
  if (show) return { hue: show.hue, title: show.title, square: false };
  const album = ALBUMS.find((a) => a.key === key);
  if (album) return { hue: album.hue, title: album.title, square: true };
  return null;
}

/**
 * Full metadata for /library/metadata/:ratingKey, or null (404).
 * @param {string} ratingKey
 */
export function lookupMetadata(ratingKey) {
  const movie = MOVIES.find((m) => m.key === ratingKey);
  if (movie) {
    return {
      ratingKey,
      type: 'movie',
      title: movie.title,
      year: movie.year,
      duration: movie.duration,
      thumb: thumbOf(movie.key),
    };
  }
  const show = SHOWS.find((s) => ratingKey.startsWith(`${s.key}-`));
  if (show) {
    return {
      ratingKey,
      type: 'episode',
      grandparentTitle: show.title,
      duration: show.duration,
      grandparentThumb: thumbOf(show.key),
      Media: [
        { videoResolution: '1080', videoCodec: 'hevc', audioCodec: 'eac3', audioChannels: 6 },
      ],
    };
  }
  const album = ALBUMS.find((a) => ratingKey.startsWith(`${a.key}-`));
  if (album) {
    const n = parseInt(ratingKey.slice(album.key.length + 1), 10) - 1;
    if (!album.tracks[n]) return null;
    return {
      ...trackOf(album, n),
      type: 'track',
      grandparentTitle: album.artist,
      parentTitle: album.title,
      parentThumb: thumbOf(album.key),
    };
  }
  return null;
}

// ── Recently added ────────────────────────────────────────────────────────────

/**
 * What /library/recentlyAdded lists, newest first: movies, seasons and albums.
 * @param {number} nowSec - "Now" in epoch seconds.
 */
export function buildRecentlyAdded(nowSec) {
  const movie = (n, librarySectionTitle = 'Movies') => {
    const { key, title, year } = MOVIES[n];
    return { ratingKey: key, type: 'movie', title, year, thumb: thumbOf(key), librarySectionTitle };
  };
  const season = (n, index) => {
    const { key, title } = SHOWS[n];
    return {
      ratingKey: `${key}-${index}`,
      type: 'season',
      title: `Season ${index}`,
      index,
      parentRatingKey: key,
      parentTitle: title,
      thumb: thumbOf(key),
      parentThumb: thumbOf(key),
      librarySectionTitle: 'TV Shows',
    };
  };
  const album = (n) => {
    const { key, title, artist } = ALBUMS[n];
    return {
      ratingKey: key,
      type: 'album',
      title,
      parentTitle: artist,
      thumb: thumbOf(key),
      librarySectionTitle: 'Music',
    };
  };
  const items = [
    movie(9),
    season(3, 2),
    movie(3),
    album(1),
    season(4, 4),
    season(4, 3),
    movie(10),
    movie(5),
    season(5, 1),
    movie(0),
    album(2),
    movie(11, 'Documentaries'),
    season(1, 2),
    movie(7),
    movie(1),
    season(2, 5),
    movie(4),
    movie(8),
  ];
  return items.map((item, i) => ({ ...item, addedAt: nowSec - Math.round((i + 0.4) * 9 * 3600) }));
}

// ── History ───────────────────────────────────────────────────────────────────

/** Tiny deterministic PRNG (mulberry32). */
function rng(seed) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Pick from `[value, weight]` pairs. */
function weighted(random, pairs) {
  const total = pairs.reduce((sum, [, w]) => sum + w, 0);
  let r = random() * total;
  for (const [value, w] of pairs) {
    r -= w;
    if (r < 0) return value;
  }
  return pairs[pairs.length - 1][0];
}

/** Who watches how much, on which devices, and what (movie / episode / track). */
const VIEWERS = [
  { id: 1, weight: 5, devices: [11, 12], mix: [5, 6, 1] },
  { id: 2, weight: 4, devices: [12, 13], mix: [3, 7, 1] },
  { id: 3, weight: 3, devices: [14, 15], mix: [2, 3, 6] },
  { id: 4, weight: 3, devices: [16], mix: [4, 5, 0] },
  { id: 5, weight: 2, devices: [17, 18], mix: [5, 2, 2] },
  { id: 6, weight: 1, devices: [19], mix: [3, 3, 0] },
];

/** Plays per hour of the day: evenings, a little at lunch, a few late. */
const HOUR_WEIGHTS = [
  3, 2, 1, 0.5, 0.2, 0.2, 0.5, 1, 1.5, 1.5, 2, 2.5, 4, 3.5, 3, 3, 4, 6, 9, 13, 15, 14, 10, 6,
];

/** How far back the demo's history goes. */
export const DEMO_HISTORY_DAYS = 800;

/** The last weeks, watched a little more every day; before them, slow growth. */
const RECENT_DAYS = 45;

/**
 * Watch history, newest first, for the last DEMO_HISTORY_DAYS days.
 * Hours are local, so the Stats heatmap shows evening peaks wherever it runs.
 * @param {number} nowSec - "Now" in epoch seconds.
 */
export function buildHistory(nowSec) {
  const older = DEMO_HISTORY_DAYS - RECENT_DAYS;
  const rows = [
    ...buildPlays(nowSec, rng(20241012), DEMO_HISTORY_DAYS - 1, RECENT_DAYS, (i) => {
      const season = 0.12 * Math.cos((2 * Math.PI * (older - i)) / 365);
      return 0.25 + 0.5 * (i / older) + season;
    }),
    // A little more watching lately than six weeks ago.
    ...buildPlays(nowSec, rng(20261221), RECENT_DAYS - 1, 0, (i) => 0.8 + 0.4 * (i / RECENT_DAYS)),
  ];
  rows.sort((a, b) => b.viewedAt - a.viewedAt);
  return rows.map((row, i) => ({ historyKey: `/status/sessions/history/${i + 1}`, ...row }));
}

/**
 * Plays from `firstDay` to `lastDay`, both in days before today.
 * @param {number} nowSec
 * @param {() => number} random
 * @param {number} firstDay
 * @param {number} lastDay
 * @param {(i: number) => number} trendOn - How busy the i-th day (from 1) is.
 */
function buildPlays(nowSec, random, firstDay, lastDay, trendOn) {
  const rows = [];
  const today = new Date(nowSec * 1000);
  today.setHours(0, 0, 0, 0);

  for (let d = firstDay; d >= lastDay; d--) {
    const day = new Date(today);
    day.setDate(today.getDate() - d);
    const weekend = [0, 5, 6].includes(day.getDay());
    const trend = trendOn(firstDay - d + 1);
    const plays = Math.round((6 + random() * 7) * (weekend ? 1.45 : 1) * trend);

    for (let p = 0; p < plays; p++) {
      const viewer = weighted(
        random,
        VIEWERS.map((v) => [v, v.weight]),
      );
      const hour = weighted(
        random,
        HOUR_WEIGHTS.map((w, h) => [h, w]),
      );
      const viewedAt = Math.floor(day.getTime() / 1000) + hour * 3600 + Math.floor(random() * 3600);
      if (viewedAt > nowSec - 60) continue;

      const kind = weighted(random, [
        ['movie', viewer.mix[0]],
        ['episode', viewer.mix[1]],
        ['track', viewer.mix[2]],
      ]);
      const base = {
        viewedAt,
        accountID: viewer.id,
        deviceID: viewer.devices[Math.floor(random() * viewer.devices.length)],
        type: kind,
      };

      if (kind === 'movie') {
        // Some films are far more popular than others: square the pick.
        const movie = MOVIES[Math.floor(random() * random() * MOVIES.length)];
        rows.push({
          ...base,
          ratingKey: movie.key,
          title: movie.title,
          year: movie.year,
          thumb: thumbOf(movie.key),
        });
      } else if (kind === 'episode') {
        const show = SHOWS[Math.floor(random() * random() * SHOWS.length)];
        const season = 1 + Math.floor(random() * show.seasons);
        const index = 1 + Math.floor(random() * 10);
        rows.push({
          ...base,
          ...episodeOf(show, season, index),
          grandparentTitle: show.title,
          grandparentRatingKey: show.key,
          grandparentThumb: thumbOf(show.key),
        });
      } else {
        const album = ALBUMS[Math.floor(random() * ALBUMS.length)];
        const track = trackOf(album, Math.floor(random() * album.tracks.length));
        rows.push({
          ...base,
          ratingKey: track.ratingKey,
          title: track.title,
          grandparentTitle: album.artist,
          parentTitle: album.title,
          parentThumb: thumbOf(album.key),
        });
      }
    }
  }

  return rows;
}

// ── Sessions ──────────────────────────────────────────────────────────────────

/** A smooth wobble between 0 and 1, for bandwidth that moves like a real stream. */
function wobble(tSec, phase) {
  return 0.5 + 0.3 * Math.sin(tSec / 9 + phase) + 0.2 * Math.sin(tSec / 3.7 + phase * 2);
}

/** Position in a looping play: moves with the clock, wraps at the end. */
function loopOffset(nowMs, duration, phaseMs) {
  return (nowMs + phaseMs) % duration;
}

/**
 * The playback sessions at `nowMs`: four that keep going (one paused) and a
 * fifth that comes and goes every few minutes, so the page has something to
 * show changing.
 * @param {number} nowMs - Epoch milliseconds.
 */
export function buildSessions(nowMs) {
  const t = nowMs / 1000;
  const movie = MOVIES[0];
  const show = SHOWS[0];
  const show2 = SHOWS[1];
  const album = ALBUMS[0];
  const track = trackOf(album, 1);
  const kbps = (base, phase) => Math.round(base * (0.75 + 0.5 * wobble(t, phase)));

  const sessions = [
    {
      sessionKey: 'demo-1',
      ratingKey: movie.key,
      type: 'movie',
      title: movie.title,
      year: movie.year,
      duration: movie.duration,
      viewOffset: loopOffset(nowMs, movie.duration, 41 * MIN),
      thumb: thumbOf(movie.key),
      User: { id: '1', title: 'alex' },
      Player: {
        title: 'Living Room TV',
        product: 'Plex for Samsung',
        version: '5.98',
        state: 'playing',
      },
      Session: { bandwidth: kbps(26000, 0), location: 'lan', id: 'demo-session-1' },
      Media: [{ videoResolution: '4k', videoCodec: 'hevc', audioCodec: 'eac3', audioChannels: 6 }],
    },
    {
      sessionKey: 'demo-2',
      ...episodeOf(show, 2, 5),
      type: 'episode',
      grandparentTitle: show.title,
      duration: show.duration,
      viewOffset: loopOffset(nowMs, show.duration, 12 * MIN),
      grandparentThumb: thumbOf(show.key),
      User: { id: '2', title: 'maria' },
      Player: {
        title: "Maria's iPhone",
        product: 'Plex for iOS',
        version: '8.45',
        state: 'playing',
      },
      Session: { bandwidth: kbps(4200, 2), location: 'wan', id: 'demo-session-2' },
      // Like Plex, what is sent; lookupMetadata() has the file.
      Media: [
        {
          videoResolution: '720',
          videoCodec: 'h264',
          audioCodec: 'aac',
          audioChannels: 2,
          Part: [{ Stream: [{ streamType: 3, selected: true, displayTitle: 'Greek (SRT)' }] }],
        },
      ],
      TranscodeSession: {
        videoDecision: 'transcode',
        audioDecision: 'transcode',
        subtitleDecision: 'burn',
        sourceVideoCodec: 'hevc',
        sourceAudioCodec: 'eac3',
        videoCodec: 'h264',
        audioCodec: 'aac',
        audioChannels: 2,
        width: 1280,
        height: 720,
        speed: 3.4,
        transcodeHwEncodingTitle: 'Intel Quick Sync',
      },
    },
    {
      sessionKey: 'demo-3',
      ratingKey: track.ratingKey,
      type: 'track',
      title: track.title,
      grandparentTitle: album.artist,
      parentTitle: album.title,
      duration: track.duration,
      viewOffset: 97_000,
      parentThumb: thumbOf(album.key),
      User: { id: '3', title: 'nikos' },
      Player: { title: "Nikos's Pixel", product: 'Plexamp', version: '4.12', state: 'paused' },
      Session: { bandwidth: 320, location: 'lan', id: 'demo-session-3' },
      Media: [{ audioCodec: 'flac' }],
    },
    {
      sessionKey: 'demo-4',
      ...episodeOf(show2, 1, 3),
      type: 'episode',
      grandparentTitle: show2.title,
      duration: show2.duration,
      viewOffset: loopOffset(nowMs, show2.duration, 30 * MIN),
      grandparentThumb: thumbOf(show2.key),
      User: { id: '4', title: 'sam' },
      Player: {
        title: 'Fire TV Stick',
        product: 'Plex for Fire TV',
        version: '10.29',
        state: 'playing',
      },
      Session: { bandwidth: kbps(9800, 4), location: 'wan', id: 'demo-session-4' },
      Media: [{ videoResolution: '1080', videoCodec: 'hevc', audioCodec: 'ac3' }],
      TranscodeSession: { videoDecision: 'copy', audioDecision: 'copy' },
    },
  ];

  // Jules starts a film for four minutes out of every six.
  const cycle = 6 * 60;
  const into = t % cycle;
  if (into < 4 * 60) {
    const film = MOVIES[3];
    sessions.push({
      sessionKey: 'demo-5',
      ratingKey: film.key,
      type: 'movie',
      title: film.title,
      year: film.year,
      duration: film.duration,
      viewOffset: Math.floor(into * 1000),
      thumb: thumbOf(film.key),
      User: { id: '5', title: 'jules' },
      Player: { title: 'MacBook Air', product: 'Plex Web', version: '4.145', state: 'playing' },
      Session: { bandwidth: kbps(7600, 6), location: 'lan', id: 'demo-session-5' },
      Media: [{ videoResolution: '1080', videoCodec: 'h264', audioCodec: 'aac' }],
    });
  }

  return sessions;
}

/** plex.tv's /api/users answer: who the owner shares this server with now. */
export function plexTvUsersXml() {
  const users = CURRENT_SHARED_ACCOUNTS.map((id) => {
    const name = ACCOUNTS.find((a) => a.id === id).name;
    return `  <User id="${id}" title="${name}" username="${name}" home="0">
    <Server id="${100 + id}" serverId="1" machineIdentifier="${DEMO_MACHINE_ID}" name="${DEMO_SERVER.friendlyName}" owned="1" pending="0"/>
  </User>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>
<MediaContainer friendlyName="myPlex" identifier="com.plexapp.plugins.myplex" totalSize="${users.length}" size="${users.length}">
${users.join('\n')}
</MediaContainer>`;
}
