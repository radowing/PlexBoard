// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import {
  ACCOUNTS,
  DEVICES,
  DEMO_MACHINE_ID,
  DEMO_HISTORY_DAYS,
  buildHistory,
  buildSessions,
  lookupMetadata,
} from '../../src/js/demo/demoData.js';
import {
  DEMO_URL,
  demoBandwidthAt,
  demoFetch,
  demoImageUrl,
} from '../../src/js/demo/demoServer.js';
import { isDemoRequested } from '../../src/js/demo/demo.js';
import { parseCurrentAccountIds } from '../../src/js/plex/currentAccounts.js';

const NOW_SEC = Math.floor(new Date(2026, 11, 21, 21, 30).getTime() / 1000);
const DAY = 86400;

const get = async (path) => (await demoFetch(`${DEMO_URL}${path}`)).json();

describe('demo history', () => {
  const history = buildHistory(NOW_SEC);

  it('is the same for the same moment', () => {
    expect(buildHistory(NOW_SEC)).toEqual(history);
  });

  it('is newest first, inside the window and never in the future', () => {
    expect(history.length).toBeGreaterThan(300);
    for (let i = 1; i < history.length; i++) {
      expect(history[i - 1].viewedAt).toBeGreaterThanOrEqual(history[i].viewedAt);
    }
    expect(history[0].viewedAt).toBeLessThanOrEqual(NOW_SEC);
    expect(history.at(-1).viewedAt).toBeGreaterThan(NOW_SEC - (DEMO_HISTORY_DAYS + 1) * DAY);
  });

  it('only names accounts and devices the server lists, and items it knows', () => {
    const accountIds = new Set(ACCOUNTS.map((a) => a.id));
    const deviceIds = new Set(DEVICES.map((d) => d.id));
    for (const row of history) {
      expect(accountIds.has(row.accountID)).toBe(true);
      expect(deviceIds.has(row.deviceID)).toBe(true);
      const meta = lookupMetadata(row.ratingKey);
      expect(meta, row.ratingKey).not.toBeNull();
      expect(meta.duration).toBeGreaterThan(0);
      expect(meta.type).toBe(row.type);
    }
  });

  it('goes back far enough for every Stats range, with plays throughout', () => {
    const ageDays = history.map((r) => (NOW_SEC - r.viewedAt) / DAY);
    for (const days of [7, 30, 91, 182, 364, 700]) {
      expect(ageDays.some((age) => age > days && age < days + 7)).toBe(true);
    }
  });

  it('peaks in the evening, local time', () => {
    const byHour = Array(24).fill(0);
    for (const row of history) byHour[new Date(row.viewedAt * 1000).getHours()]++;
    expect(byHour[20]).toBeGreaterThan(byHour[4] * 5);
  });
});

describe('demo sessions', () => {
  const t0 = new Date(2026, 11, 21, 21, 0, 0).getTime();

  it('move forward with the clock', () => {
    const before = buildSessions(t0);
    const after = buildSessions(t0 + 10_000);
    const movie = (list) => list.find((s) => s.sessionKey === 'demo-1');
    expect(movie(after).viewOffset - movie(before).viewOffset).toBe(10_000);
    for (const s of after) expect(s.viewOffset).toBeLessThan(s.duration);
  });

  it('keep a paused track still', () => {
    const track = (ms) => buildSessions(ms).find((s) => s.type === 'track');
    expect(track(t0).Player.state).toBe('paused');
    expect(track(t0 + 60_000).viewOffset).toBe(track(t0).viewOffset);
  });

  it('have one stream that comes and goes', () => {
    const counts = new Set();
    for (let m = 0; m < 6; m++) counts.add(buildSessions(t0 + m * 60_000).length);
    expect([...counts].sort()).toEqual([4, 5]);
  });

  it('report bandwidth by location', () => {
    const { lanKbps, wanKbps } = demoBandwidthAt(t0);
    expect(lanKbps).toBeGreaterThan(wanKbps);
    expect(wanKbps).toBeGreaterThan(0);
  });
});

describe('demo server', () => {
  it('answers like a Plex server', async () => {
    const root = await get('/');
    expect(root.MediaContainer.machineIdentifier).toBe(DEMO_MACHINE_ID);

    const sessions = await get('/status/sessions');
    expect(sessions.MediaContainer.Metadata.length).toBeGreaterThanOrEqual(4);

    const libs = await get('/library/sections');
    expect(libs.MediaContainer.Directory).toHaveLength(4);
    const movies = await get('/library/sections/1/all?X-Plex-Container-Size=0');
    expect(movies.MediaContainer.totalSize).toBe(1248);

    const meta = await get('/library/metadata/demo-m1');
    expect(meta.MediaContainer.Metadata[0].title).toBe('Glass Harbor');
  });

  it('pages and filters history on the server side', async () => {
    const all = await get(
      '/status/sessions/history/all?X-Plex-Container-Start=0&X-Plex-Container-Size=20',
    );
    expect(all.MediaContainer.Metadata).toHaveLength(20);
    const next = await get(
      '/status/sessions/history/all?X-Plex-Container-Start=20&X-Plex-Container-Size=20',
    );
    expect(next.MediaContainer.Metadata[0].historyKey).not.toBe(
      all.MediaContainer.Metadata[0].historyKey,
    );

    const maria = await get('/status/sessions/history/all?accountID=2&X-Plex-Container-Size=500');
    expect(maria.MediaContainer.totalSize).toBeLessThan(all.MediaContainer.totalSize);
    expect(maria.MediaContainer.Metadata.every((r) => r.accountID === 2)).toBe(true);
  });

  it('lists what was added recently, newest first, with artwork', async () => {
    const items = (await get('/library/recentlyAdded')).MediaContainer.Metadata;
    expect(new Set(items.map((i) => i.type))).toEqual(new Set(['movie', 'season', 'album']));
    for (const [i, item] of items.entries()) {
      if (i > 0) expect(item.addedAt).toBeLessThan(items[i - 1].addedAt);
      expect(demoImageUrl('/photo/:/transcode', { url: item.thumb })).toMatch(/^data:image/);
    }
  });

  it('answers for several items at once', async () => {
    const some = await get('/library/metadata/demo-m1,nope,demo-m2');
    expect(some.MediaContainer.Metadata.map((m) => m.ratingKey)).toEqual(['demo-m1', 'demo-m2']);
  });

  it('answers 404 for what it does not know', async () => {
    expect((await demoFetch(`${DEMO_URL}/library/metadata/12345`)).status).toBe(404);
    expect((await demoFetch(`${DEMO_URL}/nothing/here`)).status).toBe(404);
  });

  it('stands in for plex.tv: the owner, and who the server is shared with now', async () => {
    const user = await (await demoFetch('https://plex.tv/api/v2/user')).json();
    expect(user.friendly_name).toBe('Alex');

    const xml = await (await demoFetch('https://plex.tv/api/users')).text();
    const ids = parseCurrentAccountIds(xml, DEMO_MACHINE_ID);
    // Theo (6) watched here once but no longer has access.
    expect([...ids].sort()).toEqual(['1', '2', '3', '4', '5']);
  });
});

describe('demo artwork', () => {
  it('draws a poster as an SVG data URL, with the title escaped', () => {
    const url = demoImageUrl('/photo/:/transcode', {
      url: '/library/metadata/demo-m6/thumb',
      width: 300,
      height: 300,
    });
    expect(url.startsWith('data:image/svg+xml')).toBe(true);
    const svg = decodeURIComponent(url.split(',')[1]);
    expect(svg).toContain('SALT &amp; EMBER');
    expect(svg).not.toContain('<script');
  });

  it('leaves the title off small landscape thumbnails', () => {
    const url = demoImageUrl('/photo/:/transcode', {
      url: '/library/metadata/demo-m6/thumb',
      width: 100,
      height: 60,
    });
    expect(decodeURIComponent(url)).not.toContain('<text');
  });

  it('gives nothing for unknown images, so the page shows its placeholder', () => {
    expect(demoImageUrl('/photo/:/transcode', { url: '/somewhere/else' })).toBe('');
  });
});

describe('isDemoRequested', () => {
  it('is on with ?demo, with or without a value', () => {
    expect(isDemoRequested('?demo')).toBe(true);
    expect(isDemoRequested('?demo=1&x=2')).toBe(true);
    expect(isDemoRequested('')).toBe(false);
    expect(isDemoRequested('?demonstration')).toBe(false);
  });
});
