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
    await expect(page.locator('#kpiLibraries')).toHaveText('4');
    await expect(page.locator('#overviewMiniSessionsList .mini-session-row')).toHaveCount(3);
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
    await expect(page.locator('#historyTableBody tr')).toHaveCount(20);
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
  await expect(page.locator('#kpiLibraries')).toHaveText('4');
  expect(plexRequests).toEqual([]);

  await page.locator('#btnSignOut').click();
  await expect(page.locator('#topBarServerName')).toHaveText('Mock Server');
  await expect(page.locator('#demoBadge')).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('plexUrl'))).toBe(MOCK_URL);
});

test('on a phone, the end of every tab stays above the bottom nav', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'the bottom nav exists only on narrow screens');
  await page.goto('/?demo');
  const nav = page.locator('.sidebar');
  for (const item of await page.locator('.sidebar-nav-item').all()) {
    await item.click();
    await expect
      .poll(async () => {
        const navTop = (await nav.boundingBox()).y;
        return page.evaluate((top) => {
          const main = document.querySelector('.main-content');
          main.scrollTop = main.scrollHeight;
          const view = document.querySelector('.tab-view.active');
          const last = [...view.children].filter((el) => el.offsetHeight).pop();
          return last.getBoundingClientRect().bottom <= top;
        }, navTop);
      })
      .toBe(true);
  }
  // The app must end where the screen (and so the fixed nav) ends.
  const box = await page.locator('#app').boundingBox();
  expect(box.y + box.height).toBe(page.viewportSize().height);
});
