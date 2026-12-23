import { test, expect, MOCK_URL, MOCK_TOKEN } from './fixtures.js';
import { openTab } from './helpers.js';

/** Every play the mock server holds, newest first. */
async function mockHistory(request) {
  const res = await request.get(
    `${MOCK_URL}/status/sessions/history/all?X-Plex-Container-Size=10000&X-Plex-Token=${MOCK_TOKEN}`,
  );
  return (await res.json()).MediaContainer.Metadata;
}

/** Local midnight, `days` days ago, counting today as the first. */
function startOf(days) {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - (days - 1)).getTime() / 1000;
}

const rangeButton = (page, range) => page.locator(`[data-stats-range="${range}"]`);

test('stats KPIs match the last 30 days of mock history', async ({ page, request }) => {
  const recent = (await mockHistory(request)).filter((r) => r.viewedAt >= startOf(30));

  // Accounts 0 and 1 are both the owner.
  const users = new Set(recent.map((r) => (r.accountID === 0 ? 1 : r.accountID)));
  const titles = new Set(
    recent.map((r) => (r.type === 'episode' ? r.grandparentRatingKey : r.ratingKey)),
  );

  await page.goto('/');
  await openTab(page, 'stats');

  await expect(page.locator('#statsKpiPlays')).toHaveText(recent.length.toLocaleString('en-US'));
  await expect(page.locator('#statsKpiUsers')).toHaveText(String(users.size));
  await expect(page.locator('#statsKpiTitles')).toHaveText(String(titles.size));
  await expect(page.locator('#statsKpiAvgDaily')).toHaveText(
    `${(recent.length / 30).toFixed(1)} a day`,
  );
  await expect(page.locator('#statsErrorBanner')).toBeHidden();
});

test('watch time is the length of every play, added up', async ({ page, request }) => {
  const recent = (await mockHistory(request)).filter((r) => r.viewedAt >= startOf(30));
  const lengths = new Map();
  for (const key of new Set(recent.map((r) => r.ratingKey))) {
    const res = await request.get(`${MOCK_URL}/library/metadata/${key}?X-Plex-Token=${MOCK_TOKEN}`);
    const ms = res.ok() ? (await res.json()).MediaContainer.Metadata[0].duration : 0;
    lengths.set(key, ms ? ms / 1000 : 6000); // the deleted item is a movie
  }
  const seconds = recent.reduce((sum, r) => sum + lengths.get(r.ratingKey), 0);

  await page.goto('/');
  await openTab(page, 'stats');
  const hours = Math.floor(seconds / 3600);
  await expect(page.locator('#statsKpiWatchTime')).toHaveText(
    `${Math.floor(hours / 24)}d ${hours % 24}h`,
  );
  await expect(page.locator('#statsKpiEstimated')).toHaveText(/^\d+% estimated$/);
});

test('the range picker changes every number, and is remembered', async ({ page, request }) => {
  const all = await mockHistory(request);
  await page.goto('/');
  await openTab(page, 'stats');
  await expect(rangeButton(page, 'month')).toHaveAttribute('aria-pressed', 'true');

  for (const [range, days, label, unit] of [
    ['week', 7, '- last 7 days', 'per day'],
    ['quarter', 91, '- last 3 months', 'per week'],
    ['half', 182, '- last 6 months', 'per week'],
    ['year', 364, '- last 52 weeks', 'per week'],
    ['all', null, '- all time', 'per month'],
  ]) {
    await rangeButton(page, range).click();
    await expect(page.locator('#statsRangeLabel')).toHaveText(label);
    const plays = days ? all.filter((r) => r.viewedAt >= startOf(days)).length : all.length;
    await expect(page.locator('#statsKpiPlays')).toHaveText(plays.toLocaleString('en-US'));
    await expect(page.locator('#statsActivityUnit')).toHaveText(`plays ${unit}`);
    await expect(page.locator('[data-stats-range][aria-pressed="true"]')).toHaveCount(1);
    await expect(rangeButton(page, range)).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#statsContent')).toHaveAttribute('aria-busy', 'false');
  }

  await page.reload();
  await openTab(page, 'stats');
  await expect(rangeButton(page, 'all')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#statsKpiPlays')).toHaveText(all.length.toLocaleString('en-US'));
});

test('the last range picked wins, however slow the others are', async ({ page, request }) => {
  const all = await mockHistory(request);
  await page.goto('/');
  await openTab(page, 'stats');
  await expect(page.locator('#statsKpiPlays')).not.toHaveText('-');

  // Hold the answer for "all time" until the week is on screen.
  let release;
  const held = new Promise((resolve) => (release = resolve));
  let first = true;
  await page.route(`${MOCK_URL}/status/sessions/history/all*`, async (route) => {
    if (first) {
      first = false;
      await held;
    }
    await route.continue();
  });
  const slow = page.waitForRequest(/history\/all/);
  await rangeButton(page, 'all').click();
  await slow;
  await rangeButton(page, 'week').click();
  // The two loads can share one running request: let it go.
  const answered = page.waitForResponse(/history\/all/);
  release();
  await answered;

  const week = String(all.filter((r) => r.viewedAt >= startOf(7)).length);
  await expect(page.locator('#statsRangeLabel')).toHaveText('- last 7 days');
  await expect(page.locator('#statsKpiPlays')).toHaveText(week);
  await page.waitForTimeout(500);
  await expect(page.locator('#statsKpiPlays')).toHaveText(week);
  await expect(rangeButton(page, 'week')).toHaveAttribute('aria-pressed', 'true');
});

test('when a range cannot be loaded, the picker goes back to what is shown', async ({ page }) => {
  await page.goto('/');
  await openTab(page, 'stats');
  await expect(page.locator('#statsKpiPlays')).not.toHaveText('-');
  const plays = await page.locator('#statsKpiPlays').textContent();

  await page.route(`${MOCK_URL}/status/sessions/history/all*`, (route) =>
    route.fulfill({ status: 500, body: 'boom' }),
  );
  await rangeButton(page, 'year').click();
  await expect(page.locator('#statsErrorBanner')).toBeVisible({ timeout: 15_000 });
  await expect(rangeButton(page, 'month')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#statsKpiPlays')).toHaveText(plays);
  await expect(page.locator('#statsRangeLabel')).toHaveText('- last 30 days');
});

test('charts and ranked lists render', async ({ page }) => {
  await page.goto('/');
  await openTab(page, 'stats');

  for (const id of ['statsUsers', 'statsPlatforms', 'statsShows', 'statsMovies', 'statsArtists']) {
    await expect(page.locator(`#${id} .rank-row`).first()).toBeVisible();
  }
  await expect(page.locator('#statsShows')).toContainText('Show <img src=x');
  await expect(page.locator('#statsHeatmap .heatmap-cell')).toHaveCount(7 * 24);
  await expect(page.locator('#statsHeatmapReadout')).toHaveText(/^busiest: \w+ \d+[ap]m-\d+[ap]m$/);
  await expect(page.locator('#statsActivityLegend li')).toHaveCount(3);

  // Chart.js has drawn something onto the canvas.
  const drawn = await page.evaluate(() => {
    const canvas = document.getElementById('statsActivityChart');
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    return data.some((v, i) => i % 4 === 3 && v > 0);
  });
  expect(drawn).toBe(true);
});

test('activity switches between plays and time', async ({ page }) => {
  await page.goto('/');
  await openTab(page, 'stats');
  const tv = page.locator('#statsActivityLegend li').first();
  await expect(tv).toHaveText(/^\s*TV\s+\d+\s*$/);

  await page.locator('[data-stats-measure="time"]').click();
  await expect(page.locator('#statsActivityUnit')).toHaveText('hours per day');
  await expect(tv).toHaveText(/TV\s+(\d+d )?\d+h/);
  await expect(page.locator('[data-stats-measure][aria-pressed="true"]')).toHaveText('Time');
});

test('the numbers are compared with the period before, when there is one', async ({
  page,
  request,
}) => {
  const all = await mockHistory(request);
  await page.goto('/');
  await openTab(page, 'stats');
  const delta = page.locator('#statsDeltaPlays');

  await rangeButton(page, 'week').click();
  await expect(page.locator('#statsRangeLabel')).toHaveText('- last 7 days');
  const now = new Date();
  const until = new Date(now);
  until.setDate(now.getDate() - 7);
  const thisWeek = all.filter((r) => r.viewedAt >= startOf(7)).length;
  const before = all.filter(
    (r) => r.viewedAt >= startOf(14) && r.viewedAt < until.getTime() / 1000,
  ).length;
  const pct = Math.round(((thisWeek - before) / before) * 100);
  const change = pct === 0 ? 'Same' : `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}%`;
  await expect(delta).toHaveText(`${change} vs prev. 7 days`);

  await rangeButton(page, 'all').click();
  await expect(delta).toHaveText('since the first play');
});

test('a short history without music gets no comparison and no artists', async ({ page }) => {
  await page.route(`${MOCK_URL}/status/sessions/history/all*`, async (route) => {
    const url = new URL(route.request().url());
    const start = Number(url.searchParams.get('X-Plex-Container-Start') || 0);
    const size = Number(url.searchParams.get('X-Plex-Container-Size') || 50);
    url.searchParams.set('X-Plex-Container-Start', '0');
    url.searchParams.set('X-Plex-Container-Size', '10000');
    const { MediaContainer } = await (await route.fetch({ url: url.href })).json();
    // The server is 40 days old: the 30 days before these are not complete.
    const since = Date.now() / 1000 - 40 * 86400;
    const rows = MediaContainer.Metadata.filter((r) => r.type !== 'track' && r.viewedAt > since);
    const Metadata = rows.slice(start, start + size);
    await route.fulfill({
      json: { MediaContainer: { size: Metadata.length, totalSize: rows.length, Metadata } },
      headers: { 'Access-Control-Allow-Origin': '*' },
    });
  });
  await page.goto('/');
  await openTab(page, 'stats');
  await expect(page.locator('#statsMovies .rank-row').first()).toBeVisible();
  await expect(page.locator('#statsArtists')).toBeHidden();
  await expect(page.locator('#statsDeltaPlays')).toHaveText('nothing earlier to compare');
});

test('shows an error banner when the history cannot be loaded', async ({ page }) => {
  await page.route(`${MOCK_URL}/status/sessions/history/all*`, (route) =>
    route.fulfill({ status: 500, body: 'boom' }),
  );
  await page.goto('/');
  await openTab(page, 'stats');
  await expect(page.locator('#statsErrorBanner')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#statsLoadingOverlay')).toBeHidden();
});

test('after a reload only new plays are downloaded; Refresh downloads all again', async ({
  page,
}) => {
  const logs = [];
  page.on('console', (msg) => {
    const m = msg.text().match(/Stats: (\d+) plays, (\d+) downloaded/);
    if (m) logs.push({ plays: Number(m[1]), downloaded: Number(m[2]) });
  });
  const workers = [];
  page.on('worker', (w) => workers.push(w.url()));

  await page.goto('/');
  await openTab(page, 'stats');
  await expect.poll(() => logs.length).toBe(1);
  await expect(page.locator('#statsKpiPlays')).not.toHaveText('-');
  const plays = await page.locator('#statsKpiPlays').textContent();
  expect(logs[0].downloaded).toBe(logs[0].plays);
  await expect.poll(() => workers.some((url) => url.includes('stats.worker'))).toBe(true);

  await page.reload();
  await openTab(page, 'stats');
  await expect.poll(() => logs.length).toBe(2);
  expect(logs[1].plays).toBe(logs[0].plays);
  expect(logs[1].downloaded).toBeLessThan(5); // just the newest stored play(s) again
  await expect(page.locator('#statsKpiPlays')).toHaveText(plays);

  await page.locator('#btnRefreshStats').click();
  await expect.poll(() => logs.length).toBe(3);
  expect(logs[2].downloaded).toBe(logs[0].plays);
  await expect(page.locator('#statsKpiPlays')).toHaveText(plays);
});

test('signing out clears the numbers, as the next server may be another one', async ({ page }) => {
  await page.goto('/');
  await openTab(page, 'stats');
  await expect(page.locator('#statsContent')).toBeVisible();
  await page.locator('#btnSignOut').click();
  await expect(page.locator('#setupModal')).toBeVisible();
  await expect(page.locator('#statsContent')).toHaveClass(/\bhidden\b/);
  await expect(page.locator('#historyList .play-row')).toHaveCount(0);
});

const tooltip = (page) => page.locator('#tooltip.is-visible');

test('hovering shows what is behind a bar, a cell and a row', async ({ page, isMobile }) => {
  test.skip(isMobile, 'needs a mouse');
  await page.goto('/');
  await openTab(page, 'stats');
  await expect(page.locator('#statsShows .rank-row').first()).toBeVisible();
  await expect(tooltip(page)).toHaveCount(0);

  // The parts of a day add up to its total.
  await page.locator('#statsActivityChart').hover();
  await expect(tooltip(page).locator('.tooltip-value')).toHaveText(/^\s*\d+ plays?\s/);
  const total = parseInt(await tooltip(page).locator('.tooltip-value').innerText(), 10);
  const parts = await tooltip(page).locator('.tooltip-row-value').allInnerTexts();
  expect(parts.reduce((sum, n) => sum + Number(n), 0)).toBe(total);

  await page.locator('#statsHeatmap .heatmap-cell').nth(30).hover();
  await expect(tooltip(page).locator('.tooltip-title')).toHaveText(/^\w+day 6am-7am$/);

  // Hostile names stay text here too.
  await page.locator('#statsShows .rank-row', { hasText: 'Show <img' }).hover();
  await expect(tooltip(page).locator('.tooltip-title')).toContainText('Show <img src=x');
  await expect(tooltip(page).locator('img')).toHaveCount(0);

  await page.mouse.move(0, 0);
  await expect(tooltip(page)).toHaveCount(0);

  // The keyboard gets it too.
  await page.locator('#statsUsers .rank-link').first().focus();
  await page.keyboard.press('Tab');
  await expect(tooltip(page)).toContainText('Open their page');
  await page.keyboard.press('Escape');
  await expect(tooltip(page)).toHaveCount(0);
});

test('a tap on the heatmap shows its numbers', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'needs a touch screen');
  await page.goto('/');
  await openTab(page, 'stats');
  await page.locator('#statsHeatmap .heatmap-cell').nth(20).tap();
  await expect(tooltip(page).locator('.tooltip-value')).toHaveText(/plays?/);
  await openTab(page, 'overview');
  await expect(tooltip(page)).toHaveCount(0);
});

test('users have their picture, or an initial when it does not load', async ({ page }) => {
  await page.goto('/');
  await openTab(page, 'stats');
  const avatarOf = (name) =>
    page.locator('#statsUsers .rank-row', { hasText: name }).locator('.user-avatar');
  await expect(avatarOf('Mock Owner').locator('img')).toHaveCount(1);
  // A Plex Home profile: only the Home's own list has the picture.
  await expect(avatarOf('alice').locator('img')).toHaveCount(1);
  await expect(avatarOf('mallory')).toHaveText('m'); // answers 404
  await expect(avatarOf('mallory').locator('img')).toHaveCount(0);
});
