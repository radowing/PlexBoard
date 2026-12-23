import { test, expect, MOCK_URL, MOCK_TOKEN } from './fixtures.js';
import { openTab } from './helpers.js';

const tooltip = (page) => page.locator('#tooltip.is-visible');

test('connects to the stored server and fills the overview', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#setupModal')).toBeHidden();
  await expect(page.locator('#topBarServerName')).toHaveText('Mock Server');

  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
  await expect(page.locator('#kpiTranscoding')).toHaveText('1 transcoding');

  // 812 + 143 + 2210 + 37 items across the four libraries.
  await expect(page.locator('#librariesSummary')).toHaveText('3,202 items, scanned 1h ago');
  await expect(page.locator('.library-row')).toHaveCount(4);
  await expect(page.locator('.library-row').first()).toHaveText(/Music\s+2,210 artists/);
});

test("today's numbers are those of the plays since midnight", async ({ page, request }) => {
  const res = await request.get(
    `${MOCK_URL}/status/sessions/history/all?X-Plex-Container-Size=500&X-Plex-Token=${MOCK_TOKEN}`,
  );
  const midnight = new Date().setHours(0, 0, 0, 0) / 1000;
  const today = (await res.json()).MediaContainer.Metadata.filter((r) => r.viewedAt >= midnight);
  // Accounts 0 and 1 are both the owner.
  const users = new Set(today.map((r) => r.accountID || 1));

  await page.goto('/');
  await expect(page.locator('#todayPlays')).toHaveText(String(today.length));
  await expect(page.locator('#todayUsers')).toHaveText(String(users.size));
  await expect(page.locator('#todayPlaysDelta')).toHaveText(/^(Same|[▲▼] \d+) vs yesterday$/);
  await expect(page.locator('#todayWatchTime')).toHaveText(/^(\d+[dhm] ?)+$/);
});

test('a play that ends is counted without a reload', async ({ page, request }) => {
  const now = Math.floor(Date.now() / 1000);
  const plays = [
    { historyKey: '/a', viewedAt: now, accountID: 2, type: 'movie', ratingKey: '100' },
  ];
  await page.route(`${MOCK_URL}/status/sessions/history/all*`, (route) =>
    route.fulfill({
      json: { MediaContainer: { size: plays.length, totalSize: plays.length, Metadata: plays } },
    }),
  );
  const sockets = [];
  page.on('websocket', (ws) => sockets.push(ws));
  await page.goto('/');
  await expect(page.locator('#todayPlays')).toHaveText('1');
  await expect(page.locator('#todayWatchTime')).toHaveText('2h 0m');
  await expect.poll(() => sockets.length).toBe(1);

  plays.unshift({ ...plays[0], historyKey: '/b', accountID: 1 });
  await request.post(`${MOCK_URL}/__mock/notify`, {
    data: {
      NotificationContainer: {
        type: 'playing',
        PlaySessionStateNotification: [{ sessionKey: '3', state: 'stopped' }],
      },
    },
  });
  await expect(page.locator('#todayPlays')).toHaveText('2', { timeout: 10_000 });
  await expect(page.locator('#todayUsers')).toHaveText('2');
});

test('lists every stream with its delivery, and opens its details', async ({ page }) => {
  await page.goto('/');
  const rows = page.locator('.stream-row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Direct Play');
  await expect(rows.nth(1)).toContainText('Transcode');
  await expect(rows.nth(1)).toContainText('S01E04');
  await expect(rows.nth(1).locator('.stream-who')).toContainText('mallory <img src=x');
  await expect(rows.nth(2)).toContainText('Paused');
  // A quarter of the film has played.
  const bar = rows.nth(0).locator('.session-progress-bar');
  await expect(bar).toHaveAttribute('style', /width: 25\.\d+%/);

  await rows.nth(1).click();
  await expect(page.locator('#sessionDialog')).toBeVisible();
  await expect(page.locator('#sessionDialogTitle')).toContainText('Show <img src=x');
  await expect(tooltip(page)).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.locator('#sessionDialog')).toBeHidden();
});

test('shows more than three streams', async ({ page }) => {
  await page.route(`${MOCK_URL}/status/sessions`, async (route) => {
    const body = await (await route.fetch()).json();
    const [first] = body.MediaContainer.Metadata;
    body.MediaContainer.Metadata = Array.from({ length: 8 }, (_, i) => ({
      ...first,
      sessionKey: `s${i}`,
    }));
    await route.fulfill({ json: body });
  });
  await page.goto('/');
  await expect(page.locator('.stream-row')).toHaveCount(8);
});

test('the bandwidth is the sum of LAN and WAN, with the past on hover', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  // 12000 + 320 kbps on the LAN, 4000 over the WAN.
  await expect(page.locator('#bandwidthNow')).toHaveText('16.3 Mbps');
  await expect(page.locator('#bandwidthLan')).toHaveText('12.3 Mbps');
  await expect(page.locator('#bandwidthWan')).toHaveText('4.0 Mbps');
  if (isMobile) return;

  const chart = page.locator('#bandwidthChart');
  const { width, height } = await chart.boundingBox();
  await chart.hover({ position: { x: width - 2, y: height / 2 } });
  await expect(tooltip(page).locator('.tooltip-value')).toHaveText(/16\.3 Mbps/);
  // Nothing was measured there yet.
  await chart.hover({ position: { x: width / 4, y: height / 2 } });
  await expect(tooltip(page)).toHaveCount(0);
});

test('recently added titles have a poster each, and a show only one', async ({ page }) => {
  await page.goto('/');
  const cards = page.locator('.poster-card');
  await expect(cards).toHaveCount(6);
  await expect(cards.nth(0)).toHaveText(/The Long Night\s+2019/);
  await expect(cards.nth(1)).toHaveText(/Office Hours\s+3 seasons/);
  await expect(cards.nth(2)).toContainText('Show <img src=x');
  await expect(cards.nth(3)).toHaveText(/Low Water\s+The Breakers/);
  await expect(cards.nth(0).locator('img')).toHaveAttribute('src', /url=.*100%2Fthumb/);
});

test('a server that refuses the slow cards still shows the rest', async ({ page }) => {
  await page.route(`${MOCK_URL}/library/recentlyAdded*`, (route) => route.fulfill({ status: 403 }));
  await page.route(`${MOCK_URL}/status/sessions/history/all*`, (route) =>
    route.fulfill({ status: 403 }),
  );
  await page.goto('/');
  await expect(page.locator('#recentlyAdded')).toHaveText(/Could not load/);
  await expect(page.locator('#todayPlaysDelta')).toHaveText('not available');
  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
});

test('library names are shown as text, not markup', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#librariesList')).toContainText('Home Videos <img src=x');
});

test('the scan button scans every library', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.library-row')).toHaveCount(4);
  const scanned = new Set();
  page.on('request', (req) => {
    const [, key] = /sections\/(\d+)\/refresh$/.exec(new URL(req.url()).pathname) || [];
    if (key && req.method() === 'GET') scanned.add(key);
  });
  const button = page.locator('#btn-scan-all');
  await button.click();
  await expect(button).toBeDisabled();
  await expect.poll(() => [...scanned].sort()).toEqual(['1', '2', '3', '4']);
  await expect(button).toBeEnabled({ timeout: 8000 });
  await expect(button).toHaveText('Scan All Libraries');
});

test('signing out empties the overview', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.poster-card')).toHaveCount(6);
  await expect(page.locator('.library-row')).toHaveCount(4);
  await page.locator('#btnSignOut').click();
  await expect(page.locator('#setupModal')).toBeVisible();
  await expect(page.locator('.poster-card')).toHaveCount(0);
  await expect(page.locator('.library-row')).toHaveCount(0);
  await expect(page.locator('#todayPlays')).toHaveText('-');
  await expect(page.locator('#bandwidthNow')).toHaveText('-');
});

// Long names must not make cards taller, or the page wider.
for (const width of [320, 390, 768, 1440, 1920]) {
  test(`long names fit at ${width} px`, async ({ page }) => {
    const long = 'Dr. Strangelove or: How I Learned to Stop Worrying and Love the Bomb '.repeat(2);
    const lengthen = async (route) => {
      const body = await (await route.fetch()).json();
      const { Metadata, Directory } = body.MediaContainer;
      for (const item of Metadata || Directory) {
        for (const key of ['title', 'parentTitle', 'grandparentTitle']) {
          if (item[key]) item[key] = long;
        }
        if (item.User) item.User = { id: '77', title: long };
        if (item.Player) item.Player.title = long;
      }
      await route.fulfill({ json: body });
    };
    const measure = async () => {
      await expect(page.locator('.poster-card')).toHaveCount(6);
      await expect(page.locator('.library-row')).toHaveCount(4);
      await expect(page.locator('.stream-row')).toHaveCount(3);
      await expect(page.locator('#todayPlaysDelta')).toContainText('yesterday');
      return page.evaluate(() => ({
        heights: [...document.querySelectorAll('.overview-grid > .chart-card')].map(
          (card) => card.offsetHeight,
        ),
        wider: [...document.querySelectorAll('#view-overview *')].filter(
          (el) => el.getBoundingClientRect().right > innerWidth,
        ).length,
      }));
    };
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    const usual = await measure();
    expect(usual.wider).toBe(0);
    if (width >= 1440) {
      // Two rows of two, equally tall.
      const [bandwidth, streams, added, libraries] = usual.heights;
      expect([streams, libraries]).toEqual([bandwidth, added]);
    }

    for (const path of ['/status/sessions', '/library/sections', '/library/recentlyAdded?*']) {
      await page.route(`${MOCK_URL}${path}`, lengthen);
    }
    await page.reload();
    await expect(page.locator('.stream-name').first()).toContainText('Strangelove');
    expect(await measure()).toEqual(usual);
  });
}

test('the overview fits a 1440x900 screen without scrolling', async ({ page, isMobile }) => {
  test.skip(isMobile, 'a desktop screen');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/?demo');
  await expect(page.locator('.poster-card').first()).toBeVisible();
  const { content, screen, end } = await page.evaluate(() => {
    const main = document.querySelector('.main-content');
    const grid = document.querySelector('.overview-grid').getBoundingClientRect();
    return { content: main.scrollHeight, screen: main.clientHeight, end: grid.bottom };
  });
  expect(content).toBe(screen);
  expect(end).toBeGreaterThan(840);
  await openTab(page, 'sessions');
});
