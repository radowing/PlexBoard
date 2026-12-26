import { test, expect, MOCK_URL } from './fixtures.js';
import { openTab } from './helpers.js';

/** Record every request that leaves the page for a Plex server or plex.tv. */
function watchPlexRequests(page) {
  const seen = [];
  page.on('request', (req) => {
    const url = req.url();
    if (url.startsWith(MOCK_URL) || url.includes('plex.tv')) seen.push(url);
  });
  return seen;
}

test.describe('signed out', () => {
  test.use({ signedIn: false });

  test('the demo runs on made-up data, without Plex', async ({ page }) => {
    const plexRequests = watchPlexRequests(page);
    await page.goto('/');
    await page.locator('#linkDemo').click();

    await expect(page).toHaveURL(/\?demo$/);
    await expect(page.locator('#app')).toBeVisible();
    await expect(page.locator('#demoBadge')).toBeVisible();
    await expect(page.locator('#topBarServerName')).toHaveText('Demo Server');
    await expect(page.locator('.library-row')).toHaveCount(4);
    await expect(page.locator('.stream-row').nth(3)).toBeVisible();
    await expect(page.locator('.poster-card img').first()).toHaveAttribute('src', /^data:image/);
    await expect(page.locator('#todayPlays')).toHaveText(/^\d+$/);
    await expect
      .poll(async () => Number(await page.locator('#kpiActiveStreams').textContent()))
      .toBeGreaterThanOrEqual(4);

    await openTab(page, 'sessions');
    await expect(page.locator('.session-card').first()).toBeVisible();
    // Posters are drawn in the page.
    await expect(page.locator('.session-media-thumb').first()).toHaveAttribute(
      'src',
      /^data:image\/svg\+xml/,
    );

    await openTab(page, 'history');
    await expect(page.locator('#historyList .play-row')).toHaveCount(20);
    // Theo no longer has access, so he isn't offered as a filter.
    const users = await page.locator('#historyUserFilter option').allTextContents();
    expect(users).toContain('maria');
    expect(users).not.toContain('theo');

    await openTab(page, 'stats');
    await expect(page.locator('#statsKpiUsers')).toHaveText('6');
    expect(Number(await page.locator('#statsKpiPlays').textContent())).toBeGreaterThan(100);

    expect(plexRequests).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('plexToken'))).toBeNull();
  });

  test('leaving the demo goes back to sign-in', async ({ page }) => {
    await page.goto('/?demo');
    await expect(page.locator('#demoBadge')).toBeVisible();
    await page.locator('#btnSignOut').click();

    await expect(page).not.toHaveURL(/demo/);
    await expect(page.locator('#setupModal')).toBeVisible();
    await expect(page.locator('#app')).toBeHidden();
  });
});

test('the demo leaves a stored sign-in alone', async ({ page }) => {
  const plexRequests = watchPlexRequests(page);
  await page.goto('/?demo');
  await expect(page.locator('#topBarServerName')).toHaveText('Demo Server');
  await expect(page.locator('.library-row')).toHaveCount(4);
  expect(plexRequests).toEqual([]);

  await page.locator('#btnSignOut').click();
  await expect(page.locator('#topBarServerName')).toHaveText('Mock Server');
  await expect(page.locator('#demoBadge')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('plexUrl'))).toBe(MOCK_URL);
});

test('History opened before the app is ready still fills in', async ({ page }) => {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(/\/assets\/demoServer-.*\.js/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/?demo', { waitUntil: 'commit' });
  await openTab(page, 'history'); // once the splash has waited long enough
  await expect(page.locator('#topBarServerName')).not.toHaveText('Demo Server');
  release();
  await expect(page.locator('#historyList .play-row')).toHaveCount(20);
});

test('each tab keeps its own scroll position', async ({ page }) => {
  await page.goto('/?demo');
  const scroller = page.locator('.main-content');
  const top = () => scroller.evaluate((el) => el.scrollTop);

  await openTab(page, 'history');
  await expect(page.locator('#historyList .play-row')).toHaveCount(20);
  await scroller.evaluate((el) => (el.scrollTop = 400));

  await openTab(page, 'stats');
  await expect(page.locator('#statsShows .rank-row')).toHaveCount(5);
  expect(await top()).toBe(0);
  await scroller.evaluate((el) => (el.scrollTop = 150));

  await openTab(page, 'history');
  expect(await top()).toBe(400);
  await openTab(page, 'stats');
  expect(await top()).toBe(150);

  // From Stats to the plays behind a number: a new list, from its start.
  await page.locator('#statsShows .rank-link').first().click();
  await expect(page.locator('#view-history')).toHaveClass(/\bactive\b/);
  expect(await top()).toBe(0);
});

// Small phone, phone, phone held sideways (narrow and wide), tablet, desktop.
const SCREENS = [
  [320, 568],
  [390, 844],
  [667, 375],
  [844, 390],
  [768, 1024],
  [1280, 800],
];

for (const [width, height] of SCREENS) {
  test(`content and nav share the whole screen at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/?demo');
    // Installed apps can report a page height that is not the screen's. The
    // layout must not depend on it.
    await page.evaluate(() => {
      document.documentElement.style.height = '130vh';
      document.body.style.height = '130vh';
    });
    for (const item of await page.locator('.sidebar-nav-item').all()) {
      await item.click();
      await expect
        .poll(() =>
          page.evaluate(() => {
            const box = (sel) => document.querySelector(sel).getBoundingClientRect();
            const main = document.querySelector('.main-content');
            main.scrollTop = main.scrollHeight;
            const nav = box('.sidebar');
            const contentEnd = nav.width > nav.height ? nav.top : innerHeight;
            const last = [...document.querySelector('.tab-view.active').children]
              .filter((el) => el.offsetHeight)
              .pop();
            return {
              navReachesBottom: nav.bottom === innerHeight,
              noGapOrOverlap: box('.main-content').bottom === contentEnd,
              endVisible: last.getBoundingClientRect().bottom <= contentEnd,
            };
          }),
        )
        .toEqual({ navReachesBottom: true, noGapOrOverlap: true, endVisible: true });
    }
  });
}
