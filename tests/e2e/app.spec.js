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
  await expect(page.locator('#setupFeedback')).toContainText('expired');
  expect(await page.evaluate(() => localStorage.getItem('plexToken'))).toBeNull();
});

test('session polls never overlap when the server is slow', async ({ page }) => {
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
  const isLight = () => page.evaluate(() => document.body.classList.contains('light-theme'));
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
