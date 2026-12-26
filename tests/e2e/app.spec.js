import { test, expect, MOCK_URL } from './fixtures.js';
import { openTab, pressTab } from './helpers.js';

test('number keys switch tabs', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
  await pressTab(page, 'stats');
  await pressTab(page, 'history');
  await pressTab(page, 'sessions');
  await pressTab(page, 'overview');
});

test('keyboard focus is visible on the navigation', async ({ page, isMobile }) => {
  test.skip(isMobile, 'no keyboard on phones');
  await page.goto('/');
  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
  await page.locator('button[data-tab="sessions"]:visible').first().focus();
  const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
  expect(outline).not.toBe('none');
});

test('signing out clears the stored login', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#app')).toBeVisible();
  await page.locator('#btnSignOut').click();

  await expect(page.locator('#setupModal')).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem('plexToken'))).toBeNull();

  await page.reload();
  await expect(page.locator('#setupModal')).toBeVisible();
  await expect(page.locator('#app')).toBeHidden();
});

test('a 401 from the server signs out instead of looping', async ({ page }) => {
  await page.route(`${MOCK_URL}/status/sessions*`, (route) =>
    route.fulfill({ status: 401, json: { errors: [{ code: 401 }] } }),
  );
  await page.goto('/');

  await expect(page.locator('#setupModal')).toBeVisible();
  await expect(page.locator('#setupFeedback')).toBeVisible();
  await expect(page.locator('#setupFeedback')).toContainText('expired');
  expect(await page.evaluate(() => localStorage.getItem('plexToken'))).toBeNull();
});

test('session polls never overlap when the server is slow', async ({ page }) => {
  // Without the notification socket, polls are 2 s apart.
  await page.routeWebSocket(/websockets\/notifications/, (ws) => ws.close());
  let inFlight = 0;
  let maxInFlight = 0;
  let requests = 0;
  await page.route(`${MOCK_URL}/status/sessions*`, async (route) => {
    requests++;
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((resolve) => setTimeout(resolve, 5000));
    await route.continue().catch(() => {});
    inFlight--;
  });

  await page.goto('/');
  await page.waitForTimeout(7000);

  // Polls are 2 s apart, but each waits for the 5 s response before the next.
  expect(maxInFlight).toBe(1);
  expect(requests).toBeLessThanOrEqual(2);
});

test('nav buttons open each tab', async ({ page }) => {
  await page.goto('/');
  for (const tab of ['sessions', 'history', 'stats', 'overview']) {
    await openTab(page, tab);
  }
});

test('loads Geist from this site and talks only to Plex', async ({ page }) => {
  const hosts = new Set();
  page.on('request', (req) => hosts.add(new URL(req.url()).hostname));

  await page.goto('/');
  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
  await page.evaluate(() => document.fonts.ready);

  expect(await page.evaluate(() => document.fonts.check('14px "Geist Variable"'))).toBe(true);
  const loaded = await page.evaluate(() =>
    [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family),
  );
  expect(loaded).toContain('Geist Variable');

  // The page itself, the mock Plex server and plex.tv; no CDNs or font hosts.
  expect([...hosts].sort()).toEqual(['127.0.0.1', 'localhost', 'plex.tv']);
});

test('the theme toggle switches theme, remembers it and redraws charts', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
  const isLight = () =>
    page.evaluate(() => document.documentElement.classList.contains('light-theme'));
  const before = await isLight();

  await page.locator('#themeToggleBtn').click();
  expect(await isLight()).toBe(!before);
  expect(await page.evaluate(() => localStorage.getItem('plexboardTheme'))).toBe(
    before ? 'dark' : 'light',
  );
  // The bandwidth chart was drawn again (the fixture fails the test on any page error).
  await expect(page.locator('#bandwidthChart')).toBeVisible();

  await page.reload();
  expect(await isLight()).toBe(!before);
});

test('the token is sent in a header, and in a URL only for images', async ({ page }) => {
  const leaks = [];
  let withHeader = 0;
  page.on('request', (req) => {
    const url = new URL(req.url());
    if (url.origin !== MOCK_URL) return;
    if (req.method() === 'OPTIONS') return;
    if (url.searchParams.has('X-Plex-Token') && url.pathname !== '/photo/:/transcode') {
      leaks.push(url.pathname);
    }
    if (req.headers()['x-plex-token']) withHeader++;
  });

  await page.goto('/');
  await openTab(page, 'history');
  await expect(page.locator('#historyList .play-row')).toHaveCount(20);
  await openTab(page, 'stats');
  await expect(page.locator('#statsKpiPlays')).not.toHaveText('-');

  expect(leaks).toEqual([]);
  expect(withHeader).toBeGreaterThan(5);
});

test('shows the connection warning when the server stops answering, and recovers', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
  const warning = page.locator('#globalCorsWarning');
  await expect(warning).toBeHidden();

  await page.route(`${MOCK_URL}/status/sessions*`, (route) => route.abort('connectionrefused'));
  await expect(warning).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#retryCountdown')).toContainText('Auto-retry');

  await page.unroute(`${MOCK_URL}/status/sessions*`);
  await page.locator('#btnRetryConnection').click();
  await expect(warning).toBeHidden();
});
