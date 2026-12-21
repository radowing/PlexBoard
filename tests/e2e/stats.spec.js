import { test, expect, MOCK_URL, MOCK_TOKEN } from './fixtures.js';
import { openTab } from './helpers.js';

test('stats KPIs match the last 30 days of mock history', async ({ page, request }) => {
  const res = await request.get(
    `${MOCK_URL}/status/sessions/history/all?X-Plex-Container-Size=10000&X-Plex-Token=${MOCK_TOKEN}`,
  );
  const all = (await res.json()).MediaContainer.Metadata;
  const cutoff = Date.now() / 1000 - 30 * 86400;
  const recent = all.filter((r) => r.viewedAt >= cutoff);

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
  await expect(page.locator('#statsKpiAvgDaily')).toHaveText((recent.length / 30).toFixed(1));
  await expect(page.locator('#statsErrorBanner')).toBeHidden();
});

test('charts, heatmap and top titles render', async ({ page }) => {
  await page.goto('/');
  await openTab(page, 'stats');

  await expect(page.locator('#statsTitlesList .stats-title-row').first()).toBeVisible();
  await expect(page.locator('#statsTitlesList')).toContainText('Show <img src=x');
  await expect(page.locator('#statsHeatmap > *')).not.toHaveCount(0);

  // Chart.js has drawn something onto each canvas.
  for (const id of [
    'statsPlaysChart',
    'statsContentTypeChart',
    'statsAvgDurationChart',
    'statsPlatformChart',
  ]) {
    const hasChart = await page.evaluate((canvasId) => {
      const canvas = document.getElementById(canvasId);
      const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
      return data.some((v, i) => i % 4 === 3 && v > 0);
    }, id);
    expect(hasChart, id).toBe(true);
  }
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
