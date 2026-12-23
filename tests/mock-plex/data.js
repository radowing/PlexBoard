// Fake Plex data for the mock server. Deterministic for a given `now`, so the
// e2e tests can work out what the page should show.
//
// Some strings are hostile on purpose: if any of them ends up as HTML instead
// of text, the onerror handler sets window.__xss and the tests fail.

export const MOCK_TOKEN = 'mock-token';

export const XSS = `<img src=x onerror="window.__xss=(window.__xss||0)+1">`;

/** A title a spreadsheet would run as a formula if the CSV export didn't neutralise it. */
export const FORMULA_TITLE = '=HYPERLINK("https://example.invalid","click")';

/** Account 1 is the server owner; 0 is how Plex reports the owner in some rows. */
export const ACCOUNTS = [
  { id: 0, name: '' },
  { id: 1, name: 'owner' },
  { id: 2, name: 'alice' },
  { id: 3, name: `mallory ${XSS}` },
];

export const DEVICES = [
  { id: 11, name: 'Living Room TV', platform: 'tizen', product: 'Plex for Samsung' },
  { id: 12, name: "Alice's iPhone", platform: 'iOS', product: 'Plex for iOS' },
  { id: 13, name: `Laptop ${XSS}`, platform: 'Flutter', product: 'Plezy' },
  { id: 14, name: 'Office PC', platform: 'Windows', product: 'Plex for Windows' },
];

export const LIBRARIES = [
  { key: '1', title: 'Movies', type: 'movie', count: 812 },
  { key: '2', title: 'TV Shows', type: 'show', count: 143 },
  { key: '3', title: 'Music', type: 'artist', count: 2210 },
  { key: '4', title: `Home Videos ${XSS}`, type: 'movie', count: 37 },
];

const MOVIES = [
  { ratingKey: '100', title: 'The Long Night', year: 2019, duration: 7_200_000 },
  { ratingKey: '101', title: XSS, year: 2021, duration: 5_400_000 },
  { ratingKey: '102', title: FORMULA_TITLE, year: 2020, duration: 6_000_000 },
  { ratingKey: '103', title: 'Quiet Harbour', year: 2015, duration: 6_300_000 },
  // Deleted from the library: /library/metadata/104 answers 404.
  { ratingKey: '104', title: 'Gone Missing', year: 2011, duration: 0 },
];

const SHOWS = [
  { grandparentRatingKey: '200', grandparentTitle: 'Office Hours', duration: 1_380_000 },
  { grandparentRatingKey: '210', grandparentTitle: `Show ${XSS}`, duration: 2_640_000 },
];

const TRACKS = [
  {
    ratingKey: '300',
    title: 'Morning Tide',
    grandparentTitle: 'The Breakers',
    parentTitle: 'Low Water',
    duration: 215_000,
  },
  // Under 100 seconds, and still in milliseconds.
  {
    ratingKey: '301',
    title: 'Interlude',
    grandparentTitle: 'The Breakers',
    parentTitle: 'Low Water',
    duration: 95_000,
  },
];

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

const DAY = 86400;

/**
 * Build history rows, newest first: 340 over the last 45 days, and 300 over the
 * two and a half years before, for the longer Stats ranges. Together they take
 * more than one page of 500.
 * @param {number} nowSec - "Now" in epoch seconds.
 */
export function buildHistory(nowSec) {
  const recent = buildRows(rng(42), 340, 1, (random) => nowSec - Math.floor(random() * 45 * DAY));
  const older = buildRows(
    rng(43),
    300,
    341,
    (random) => nowSec - Math.floor((45 + random() * 900) * DAY),
  );
  return [...recent, ...older].sort((a, b) => b.viewedAt - a.viewedAt);
}

function buildRows(random, count, firstId, pickTime) {
  const pick = (list) => list[Math.floor(random() * list.length)];
  const rows = [];

  for (let i = 0; i < count; i++) {
    const viewedAt = pickTime(random);
    const account = pick([1, 1, 2, 2, 3, 0]);
    const device = pick(DEVICES);
    const decision = pick(['directplay', 'directplay', 'copy', 'transcode']);
    const base = {
      historyKey: `/status/sessions/history/${firstId + i}`,
      viewedAt,
      accountID: account,
      deviceID: device.id,
      transcodeDecision: decision,
    };

    const kind = random();
    if (kind < 0.4) {
      const m = pick(MOVIES);
      rows.push({ ...base, type: 'movie', ...m, duration: undefined });
    } else if (kind < 0.85) {
      const s = pick(SHOWS);
      const season = 1 + Math.floor(random() * 3);
      const episode = 1 + Math.floor(random() * 10);
      rows.push({
        ...base,
        type: 'episode',
        ratingKey: `${s.grandparentRatingKey}${season}${String(episode).padStart(2, '0')}`,
        grandparentRatingKey: s.grandparentRatingKey,
        grandparentTitle: s.grandparentTitle,
        title: `Episode ${episode}`,
        parentIndex: season,
        index: episode,
      });
    } else {
      rows.push({ ...base, type: 'track', ...pick(TRACKS), duration: undefined });
    }
  }

  return rows;
}

/**
 * /library/recentlyAdded, newest first: movies, seasons and albums. "Office
 * Hours" was added whole, so the page should make one poster of its seasons.
 */
export function buildRecentlyAdded(nowSec) {
  const thumbOf = (key) => `/library/metadata/${key}/thumb/1`;
  const movie = ({ ratingKey, title, year }) => ({
    ratingKey,
    type: 'movie',
    title,
    year,
    thumb: thumbOf(ratingKey),
    librarySectionTitle: 'Movies',
  });
  const season = (show, index) => ({
    ratingKey: `${show.grandparentRatingKey}${index}`,
    type: 'season',
    title: `Season ${index}`,
    index,
    parentRatingKey: show.grandparentRatingKey,
    parentTitle: show.grandparentTitle,
    thumb: thumbOf(`${show.grandparentRatingKey}${index}`),
    parentThumb: thumbOf(show.grandparentRatingKey),
    librarySectionTitle: 'TV Shows',
  });
  const items = [
    movie(MOVIES[0]),
    season(SHOWS[0], 3),
    season(SHOWS[0], 2),
    season(SHOWS[0], 1),
    season(SHOWS[1], 1),
    {
      ratingKey: '30',
      type: 'album',
      title: TRACKS[0].parentTitle,
      parentRatingKey: '3',
      parentTitle: TRACKS[0].grandparentTitle,
      year: 2022,
      thumb: thumbOf('30'),
      librarySectionTitle: 'Music',
    },
    movie(MOVIES[1]),
    movie(MOVIES[3]),
  ];
  return items.map((item, i) => ({ ...item, addedAt: nowSec - (i + 1) * 5 * 3600 }));
}

/** Metadata for /library/metadata/:ratingKey, or null for a 404. */
export function lookupMetadata(ratingKey) {
  const movie = MOVIES.find((m) => m.ratingKey === ratingKey);
  if (movie) {
    if (!movie.duration) return null;
    return { ...movie, type: 'movie', thumb: `/library/metadata/${ratingKey}/thumb/1` };
  }
  const track = TRACKS.find((t) => t.ratingKey === ratingKey);
  if (track) {
    return { ...track, type: 'track', parentThumb: '/library/metadata/30/thumb/1' };
  }
  const show = SHOWS.find((s) => ratingKey.startsWith(s.grandparentRatingKey));
  if (show) {
    return {
      ratingKey,
      type: 'episode',
      duration: show.duration,
      // Two versions of the file; the session plays the second.
      Media: [
        { id: 20, videoResolution: '4k', videoCodec: 'hevc', audioCodec: 'eac3' },
        { id: 21, videoResolution: '1080', videoCodec: 'hevc', audioCodec: 'aac' },
      ],
      grandparentThumb: `/library/metadata/${show.grandparentRatingKey}/thumb/1`,
    };
  }
  return null;
}

/**
 * The active sessions: a direct-play movie on the LAN, a transcoding episode
 * over the WAN (hostile title and user name) and a paused track.
 * @param {string} origin - The mock server's own origin, for avatar URLs.
 */
export function buildSessions(origin) {
  return [
    {
      sessionKey: '1',
      ratingKey: '100',
      type: 'movie',
      title: 'The Long Night',
      year: 2019,
      duration: 7_200_000,
      viewOffset: 1_800_000,
      thumb: '/library/metadata/100/thumb/1',
      User: { id: '1', title: 'owner', thumb: `${origin}/avatar/owner.png` },
      Player: { title: 'Living Room TV', product: 'Plex for Samsung', state: 'playing' },
      Session: { id: 'session-1', bandwidth: 12000, location: 'lan' },
      Media: [{ videoResolution: '4k', videoCodec: 'hevc', audioCodec: 'eac3' }],
    },
    {
      sessionKey: '2',
      ratingKey: '2101',
      type: 'episode',
      grandparentTitle: `Show ${XSS}`,
      title: XSS,
      parentIndex: 1,
      index: 4,
      duration: 2_640_000,
      viewOffset: 600_000,
      grandparentThumb: '/library/metadata/210/thumb/1',
      // This avatar 404s, so the page must fall back to the initial.
      User: { id: '3', title: `mallory ${XSS}`, thumb: `${origin}/avatar/missing.png` },
      Player: { title: `Laptop ${XSS}`, product: 'Plezy', state: 'playing' },
      Session: { id: 'session-2', bandwidth: 4000, location: 'wan' },
      // While Plex transcodes, Media is what it sends. The file is in lookupMetadata().
      Media: [{ id: 21, videoResolution: '720', videoCodec: 'h264', audioCodec: 'aac' }],
      TranscodeSession: {
        videoDecision: 'transcode',
        audioDecision: 'copy',
        sourceVideoCodec: 'hevc',
        videoCodec: 'h264',
        width: 1280,
        height: 536,
        audioCodec: 'aac',
      },
    },
    {
      sessionKey: '3',
      ratingKey: '300',
      type: 'track',
      ...TRACKS[0],
      viewOffset: 60_000,
      parentThumb: '/library/metadata/30/thumb/1',
      User: { id: '2', title: 'alice' },
      Player: { title: "Alice's iPhone", product: 'Plexamp', state: 'paused' },
      Session: { id: 'session-3', bandwidth: 320, location: 'lan' },
      Media: [{ audioCodec: 'flac' }],
    },
  ];
}

/** The mock server's machineIdentifier (also in its `/` and `/identity` answers). */
export const MACHINE_ID = 'mock-machine-id';

/**
 * plex.tv's /api/users answer for the mock owner: alice (2) still has this
 * server; mallory (3) has history here but now only has another server.
 */
export const PLEX_TV_USERS_XML = `<?xml version="1.0" encoding="UTF-8"?>
<MediaContainer friendlyName="myPlex" identifier="com.plexapp.plugins.myplex" totalSize="2" size="2">
  <User id="2" title="alice" username="alice" home="0">
    <Server id="101" serverId="9" machineIdentifier="${MACHINE_ID}" name="Mock Server" owned="1" pending="0"/>
  </User>
  <User id="3" title="mallory" username="mallory" home="0">
    <Server id="102" serverId="10" machineIdentifier="another-server" name="Other" owned="1" pending="0"/>
  </User>
</MediaContainer>`;

/** plex.tv's list of the mock owner's Plex Home: the only place with alice's picture. */
export const PLEX_TV_HOME_XML = `<?xml version="1.0" encoding="UTF-8"?>
<MediaContainer friendlyName="myPlex" identifier="com.plexapp.plugins.myplex" size="1">
  <User id="2" title="alice" admin="0" restricted="1" thumb="http://127.0.0.1:32400/avatar/alice.png"/>
</MediaContainer>`;
