import { test, expect, MOCK_URL, MOCK_TOKEN } from './fixtures.js';
import { openTab } from './helpers.js';

const hash = (page) => page.evaluate(() => window.location.hash);
const activeTab = (page) => page.locator('.tab-view.active');

/** Every play the mock server holds, newest first. */
async function mockHistory(request) {
  const res = await request.get(
    `${MOCK_URL}/status/sessions/history/all?X-Plex-Container-Size=10000&X-Plex-Token=${MOCK_TOKEN}`,
  );
  return (await res.json()).MediaContainer.Metadata;
}

test('every tab has an address, which Back and a reload follow', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
  expect(await hash(page)).toBe('');

  await openTab(page, 'sessions');
  await expect(page).toHaveURL(/\/#sessions$/);
  await expect(page).toHaveTitle('Sessions - PlexBoard');
  await openTab(page, 'stats');
  await expect(page).toHaveURL(/#stats\?range=month$/);

  await page.reload();
  await expect(activeTab(page)).toHaveId('view-stats');
  await expect(page.locator('#statsKpiPlays')).not.toHaveText('-');

  await page.goBack();
  await expect(activeTab(page)).toHaveId('view-sessions');
  await page.goBack();
  await expect(activeTab(page)).toHaveId('view-overview');
  await page.goForward();
  await expect(activeTab(page)).toHaveId('view-sessions');
});

test('filters and the time range are in the address, not in the Back steps', async ({ page }) => {
  await page.goto('/#history?type=movie&range=quarter');
  await expect(page.locator('#historyTypeFilter')).toHaveValue('movie');
  await expect(page.locator('#historyRangeFilter')).toHaveValue('quarter');
  await expect(page.locator('#historyList .play-row').first()).toBeVisible();

  await page.locator('#historySearch').fill('long night');
  await expect(page).toHaveURL(/#history\?type=movie&range=quarter&search=long\+night$/);
  await openTab(page, 'stats');
  await page.locator('[data-stats-range="week"]').click();
  await expect(page).toHaveURL(/#stats\?range=week$/);

  await page.goBack();
  await expect(activeTab(page)).toHaveId('view-history');
  await expect(page.locator('#historySearch')).toHaveValue('long night');
  await expect(page.locator('#historyTypeFilter')).toHaveValue('movie');
});

test('an address that means nothing opens the Overview', async ({ page }) => {
  await page.goto('/#user/<img src=x>');
  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
  await expect(activeTab(page)).toHaveId('view-overview');
  expect(await hash(page)).toBe('');
});

test('signing out clears the address', async ({ page }) => {
  await page.goto('/#user/2');
  await expect(page.locator('#userHeader h2')).toHaveText('alice');
  await page.locator('#btnSignOut').click();
  await expect(page.locator('#setupModal')).toBeVisible();
  expect(await hash(page)).toBe('');
});

test("a user's page has their numbers only", async ({ page, request }) => {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 29).getTime() / 1000;
  const all = await mockHistory(request);
  const recent = all.filter((r) => r.viewedAt >= from);
  const hers = recent.filter((r) => r.accountID === 2);

  await page.goto('/');
  await openTab(page, 'stats');
  await page.locator('#statsUsers .rank-link', { hasText: 'alice' }).click();

  await expect(page).toHaveURL(/#user\/2\?range=month$/);
  await expect(page).toHaveTitle('alice - PlexBoard');
  await expect(page.locator('#userHeader h2')).toHaveText('alice');
  await expect(page.locator('.user-status')).toHaveText('Watching Morning Tide');
  await expect(page.locator('#statsKpiPlays')).toHaveText(String(hers.length));
  await expect(page.locator('#statsKpiUsers')).toHaveText(
    `${Math.round((hers.length / recent.length) * 100)}%`,
  );
  await expect(page.locator('#userRecent .recent-row')).toHaveCount(6);
  await expect(page.locator('#statsUsers')).toBeHidden();
  await expect(page.locator('#statsPlatformsTitle')).toHaveText('Devices');
  await expect(page.locator('#statsPlatforms')).toContainText('Living Room TV');

  // The time range stays theirs.
  await page.locator('[data-stats-range="all"]').click();
  const total = all.filter((r) => r.accountID === 2).length;
  await expect(page.locator('#statsKpiPlays')).toHaveText(String(total));

  // Their plays, and back.
  await page.getByRole('button', { name: 'All plays' }).click();
  await expect(page).toHaveURL(/#history\?user=2$/);
  await expect(page.locator('#historyCount')).toHaveText(`- ${total} plays`);
  await page.goBack();
  await expect(page.locator('#userHeader h2')).toHaveText('alice');
  await expect(page.locator('#statsKpiPlays')).toHaveText(String(total));

  // The Stats tab is everyone's again.
  await openTab(page, 'stats');
  await expect(page.locator('#userHeader')).toBeHidden();
  await expect(page.locator('#statsKpiPlays')).toHaveText(String(all.length));
  await expect(page.locator('#statsUsers .rank-row').first()).toBeVisible();
});

test('names in History and in the session details lead to the page', async ({ page }) => {
  await page.goto('/#history?user=3');
  // plex.tv says mallory has no access any more; the plays are still there.
  await page.locator('button.play-user-name').first().click();
  await expect(page.locator('#userHeader h2')).toHaveText(/^mallory <img src=x/);
  await expect(page.locator('#statsKpiPlays')).toHaveText(/^\d+$/);

  await openTab(page, 'sessions');
  await page.locator('.session-card').nth(0).click();
  await page.locator('#sessionDialog .user-link').click();
  await expect(page.locator('#sessionDialog')).toBeHidden();
  await expect(page).toHaveURL(/#user\/1\?/);
  // The mock's owner has plays as account 1 and as account 0.
  await expect(page.locator('#userHeader h2')).toHaveText('Mock Owner');
});

test("a user's page fits a small phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/#user/3'); // the one with the long name
  await expect(page.locator('#userRecent .recent-row')).toHaveCount(6);
  const { wider, overlaps } = await page.evaluate(() => {
    const visible = [...document.querySelectorAll('#view-stats *')];
    const rows = [...document.querySelectorAll('.recent-row')];
    return {
      wider: visible.filter((el) => el.getBoundingClientRect().right > innerWidth).length,
      overlaps: rows.filter((row) => {
        const [poster, title, when] = [...row.children].map((el) => el.getBoundingClientRect());
        return poster.right > title.left || title.right > when.left;
      }).length,
    };
  });
  expect({ wider, overlaps }).toEqual({ wider: 0, overlaps: 0 });
});

test('a user without plays has a page too', async ({ page }) => {
  await page.goto('/#user/999');
  await expect(page.locator('#userHeader h2')).toHaveText('Account 999');
  await expect(page.locator('.user-status')).toHaveText('No plays yet');
  await expect(page.locator('#statsKpiPlays')).toHaveText('0');
  await expect(page.locator('#userRecent')).toHaveText('No plays in this period');
});

test('lists have gold bars only; types differ where they are compared', async ({ page }) => {
  await page.goto('/#stats');
  await expect(page.locator('#statsArtists .rank-row').first()).toBeVisible();
  const colorsOf = (selector) =>
    page
      .locator(selector)
      .evaluateAll((els) => [...new Set(els.map((el) => getComputedStyle(el).backgroundColor))]);
  expect(await colorsOf('.rank-row:not(.is-rest) .rank-bar span')).toHaveLength(1);

  const inStats = await colorsOf('#statsActivityLegend .legend-swatch');
  expect(inStats).toHaveLength(3);
  await expect(page.locator('#statsActivityLegend li')).toHaveText([/TV/, /Movies/, /Music/]);
  await openTab(page, 'overview');
  await expect(page.locator('.library-row')).toHaveCount(4);
  // Four libraries, two of them films: each has a colour of its own.
  const inLibraries = await colorsOf('#librariesList .legend-swatch');
  expect(inLibraries).toHaveLength(4);
  expect(inLibraries).toEqual(expect.arrayContaining(inStats));
});

// While the app still preloads the Stats, and long after.
for (const wait of [0, 2500]) {
  test(`a user's page follows a play that ends ${wait} ms after opening`, async ({
    page,
    request,
  }) => {
    const now = Math.floor(Date.now() / 1000);
    const play = { accountID: 9, type: 'movie', title: 'The Long Night', ratingKey: '100' };
    const plays = [{ ...play, historyKey: '/a', viewedAt: now - 7300 }];
    await page.route(`${MOCK_URL}/status/sessions/history/all*`, (route) =>
      route.fulfill({
        json: { MediaContainer: { size: plays.length, totalSize: plays.length, Metadata: plays } },
      }),
    );
    const sockets = [];
    page.on('websocket', (ws) => sockets.push(ws));
    await page.goto('/#user/9');
    await expect(page.locator('.user-status')).toHaveText('Last play 2h ago, 1 play in all');
    await expect.poll(() => sockets.length).toBe(1);

    await page.waitForTimeout(wait);
    plays.unshift({ ...play, historyKey: '/b', viewedAt: now });
    await request.post(`${MOCK_URL}/__mock/notify`, {
      data: {
        NotificationContainer: {
          type: 'playing',
          PlaySessionStateNotification: [{ sessionKey: '3', state: 'stopped' }],
        },
      },
    });
    await expect(page.locator('.user-status')).toHaveText(
      /^Last play (just now|1m ago), 2 plays in all$/,
      { timeout: 10_000 },
    );
    await expect(page.locator('#statsKpiPlays')).toHaveText('2');
  });
}

test('the open tab has one colour, also under the pointer', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 840 }); // the bottom bar, with a mouse
  await page.goto('/');
  const tab = page.locator('.sidebar-nav-item[data-tab="sessions"]');
  await tab.click();
  await tab.hover();
  const gold = await tab.locator('svg').evaluate((el) => getComputedStyle(el).color);
  await expect(tab.locator('span')).toHaveCSS('color', gold);
});

test('the gold line is at the open tab', async ({ page, isMobile }) => {
  await page.goto('/#history');
  await expect(page.locator('#splash')).toHaveCount(0);
  /** How many tabs along the line is, from how far it has moved. */
  const place = () =>
    page.locator('.sidebar-nav').evaluate((nav, mobile) => {
      const { transform } = getComputedStyle(nav, '::before');
      const { e, f } = new DOMMatrix(transform);
      const tab = nav.querySelector('.sidebar-nav-item').getBoundingClientRect();
      return mobile ? e / tab.width : f / tab.height;
    }, isMobile);
  await expect.poll(place).toBeCloseTo(2, 1);
  await openTab(page, 'stats');
  await expect.poll(place).toBeCloseTo(3, 1);
  await openTab(page, 'overview');
  await expect.poll(place).toBeCloseTo(0, 1);
});
