import { readFile } from 'node:fs/promises';
import { test, expect, MOCK_URL, MOCK_TOKEN } from './fixtures.js';
import { openTab } from './helpers.js';

const PAGE_SIZE = 20;

/** All history rows the mock server holds, newest first. */
async function mockHistory(request) {
  const res = await request.get(
    `${MOCK_URL}/status/sessions/history/all?X-Plex-Container-Size=10000&X-Plex-Token=${MOCK_TOKEN}`,
  );
  return (await res.json()).MediaContainer.Metadata;
}

const rows = (page) => page.locator('#historyList .play-row');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await openTab(page, 'history');
  await expect(rows(page)).toHaveCount(PAGE_SIZE);
});

test('pages through the history', async ({ page }) => {
  const label = page.locator('#historyPaginationLabel');
  const prev = page.locator('#btnPrevHistory');
  const next = page.locator('#btnNextHistory');

  await expect(label).toHaveText(/^Page 1 of \d+$/);
  await expect(prev).toBeDisabled();
  const firstRowPage1 = await rows(page).first().textContent();

  await next.click();
  await expect(label).toHaveText(/^Page 2 of \d+$/);
  await expect(prev).toBeEnabled();
  await expect(rows(page)).toHaveCount(PAGE_SIZE);
  await expect(rows(page).first()).not.toHaveText(firstRowPage1);

  await prev.click();
  await expect(label).toHaveText(/^Page 1 of \d+$/);
  await expect(rows(page).first()).toHaveText(firstRowPage1);
});

test('the user filter is applied by the server', async ({ page, request }) => {
  const filter = page.locator('#historyUserFilter');
  await expect(filter.locator('option')).toHaveCount(3);

  const historyRequest = page.waitForRequest(
    (req) =>
      req.url().includes('/status/sessions/history/all') && req.url().includes('accountID=2'),
  );
  await filter.selectOption({ label: 'alice' });
  await historyRequest;

  const expected = (await mockHistory(request)).filter((r) => r.accountID === 2).length;
  await expect(rows(page)).toHaveCount(Math.min(expected, PAGE_SIZE));
  // The rows from before stay until the answer is there: wait for them to go.
  const names = rows(page).locator('.play-user-name');
  await expect(names.filter({ hasNotText: /^alice$/ })).toHaveCount(0);
  await expect(page.locator('#historyPaginationLabel')).toHaveText(/^Page 1 of \d+$/);
});

test('the user filter lists only people who can use the server now', async ({ page }) => {
  // mallory has history here, but plex.tv says the server isn't shared with them any more.
  const options = page.locator('#historyUserFilter option');
  await expect(options).toHaveText(['All users', 'alice', 'Mock Owner']);
});

test.describe('when plex.tv cannot say who has access', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('https://plex.tv/api/users', (route) => route.fulfill({ status: 503 }));
  });

  test('the user filter lists every account with history', async ({ page }) => {
    // The outer beforeEach already loaded the page; load it again with the route in place.
    await page.reload();
    await openTab(page, 'history');
    await expect(page.locator('#historyUserFilter option')).toHaveText([
      'All users',
      'alice',
      /^mallory <img/,
      'Mock Owner',
    ]);
  });
});

test('search covers the whole history, not just this page', async ({ page, request }) => {
  const all = await mockHistory(request);
  const expected = all.filter((r) => r.title === 'Quiet Harbour').length;
  expect(expected).toBeGreaterThan(PAGE_SIZE);

  await page.locator('#historySearch').fill('harbour QUIET');
  await expect(page.locator('#historyCount')).toHaveText(`- ${expected} plays`);
  await expect(rows(page)).toHaveCount(PAGE_SIZE);
  for (const title of await rows(page).locator('.play-title-main').allTextContents()) {
    expect(title).toBe('Quiet Harbour');
  }

  // The filters add up.
  const month = new Date();
  const since = new Date(month.getFullYear(), month.getMonth(), month.getDate() - 29) / 1000;
  const narrowed = all.filter(
    (r) => r.title === 'Quiet Harbour' && r.accountID === 2 && r.viewedAt >= since,
  ).length;
  await page.locator('#historyRangeFilter').selectOption('month');
  await page.locator('#historyUserFilter').selectOption({ label: 'alice' });
  await expect(page.locator('#historyCount')).toHaveText(
    `- ${narrowed} ${narrowed === 1 ? 'play' : 'plays'}`,
  );

  await page.locator('#btnClearHistoryFilters').click();
  await expect(page.locator('#historyCount')).toHaveText(`- ${all.length} plays`);
  await expect(page.locator('#historySearch')).toHaveValue('');
  await expect(page.locator('#btnClearHistoryFilters')).toBeHidden();
});

test('a search without results says so and offers a way back', async ({ page }) => {
  await page.locator('#historySearch').fill('no such title');
  await expect(page.locator('#historyList')).toContainText('No plays match these filters.');
  await expect(rows(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(rows(page)).toHaveCount(PAGE_SIZE);
});

test('plays are grouped by day', async ({ page, request }) => {
  const shown = (await mockHistory(request)).slice(0, PAGE_SIZE);
  const days = new Set(shown.map((r) => new Date(r.viewedAt * 1000).toDateString()));
  await expect(page.locator('.history-day-label')).toHaveCount(days.size);
});

test('nothing sticks out sideways on a small phone, long names included', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('.play-user-name, .play-device, .play-title-main')) {
      el.textContent = 'A very long name that does not fit '.repeat(3);
    }
  });
  const sticksOut = await page.evaluate(() => {
    const main = document.querySelector('.main-content');
    const wide = [...document.querySelectorAll('#view-history *')].filter(
      (el) => el.getBoundingClientRect().right > window.innerWidth,
    );
    return { scroll: main.scrollWidth - main.clientWidth, clipped: wide.length };
  });
  expect(sticksOut).toEqual({ scroll: 0, clipped: 0 });
  // What phones used to hide.
  for (const part of ['.play-poster', '.play-time', '.play-device', '.play-duration']) {
    await expect(rows(page).first().locator(part)).toBeVisible();
  }
});

test('Stats lead to the plays behind their numbers', async ({ page }) => {
  await openTab(page, 'stats');
  const movie = page.locator('#statsMovies .rank-row').first();
  const name = await movie.locator('.rank-name').innerText();
  const plays = await movie.locator('.rank-value').innerText();
  await movie.getByRole('button').click();

  await expect(page.locator('#view-history')).toHaveClass(/\bactive\b/);
  await expect(page.locator('#historySearch')).toHaveValue(name);
  await expect(page.locator('#historyTypeFilter')).toHaveValue('movie');
  await expect(page.locator('#historyRangeFilter')).toHaveValue('month');
  await expect(page.locator('#historyCount')).toHaveText(`- ${plays} plays`);

  await openTab(page, 'stats');
  const user = page.locator('#statsUsers .rank-row').first();
  const userPlays = await user.locator('.rank-value').innerText();
  await user.getByRole('button').click();
  await expect(page.locator('#historySearch')).toHaveValue('');
  await expect(page.locator('#historyCount')).toHaveText(`- ${userPlays} plays`);
});

test('CSV export holds every match and neutralises spreadsheet formulas', async ({
  page,
  request,
}) => {
  const movies = (await mockHistory(request)).filter((r) => r.type === 'movie');
  await page.locator('#historyTypeFilter').selectOption('movie');
  await expect(page.locator('#historyCount')).toHaveText(`- ${movies.length} plays`);

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnExportCSV').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^plexboard-history-\d{4}-\d{2}-\d{2}\.csv$/);

  const csv = await readFile(await download.path(), 'utf8');
  const lines = csv.split('\n');
  expect(lines[0]).toBe('Title,Subtitle,User,Date Watched,Duration (min),Device');
  expect(lines).toHaveLength(movies.length + 1);
  expect(csv).toContain(`"'=HYPERLINK(""https://example.invalid"",""click"")"`);
  // No field may start with a formula character.
  expect(csv).not.toMatch(/(^|,)"[=+\-@]/m);
});

test('a title deleted from the server keeps its poster and its length', async ({ page }) => {
  // Red, so that the copy can't be taken for the mock's empty picture.
  const poster = `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="120"><rect width="80" height="120" fill="red"/></svg>`;
  let deleted = false;
  const now = Math.floor(Date.now() / 1000);
  const play = {
    historyKey: '/x',
    viewedAt: now,
    accountID: 1,
    type: 'movie',
    ratingKey: '900',
    title: 'Here Today',
    thumb: '/library/metadata/900/thumb/1',
  };
  await page.route(`${MOCK_URL}/status/sessions/history/all*`, (route) =>
    route.fulfill({ json: { MediaContainer: { size: 1, totalSize: 1, Metadata: [play] } } }),
  );
  await page.route(`${MOCK_URL}/library/metadata/900*`, (route) =>
    deleted
      ? route.fulfill({ status: 404, json: {} })
      : route.fulfill({
          json: { MediaContainer: { Metadata: [{ ...play, duration: 4_980_000 }] } },
        }),
  );
  await page.route(
    (url) => url.pathname === '/photo/:/transcode' && url.search.includes('900'),
    (route) =>
      deleted
        ? route.fulfill({ status: 404, json: {} })
        : route.fulfill({ body: poster, contentType: 'image/svg+xml' }),
  );
  const row = rows(page).first();
  const storedPosters = () =>
    page.evaluate(async () => {
      // Opening it before the app has would create an empty one.
      const databases = await indexedDB.databases();
      if (!databases.some(({ name }) => name === 'plexboard-posters')) return [];
      return new Promise((resolve) => {
        const open = indexedDB.open('plexboard-posters');
        open.onsuccess = () => {
          const db = open.result;
          const all = db.transaction('posters').objectStore('posters').getAllKeys();
          all.onsuccess = () => (db.close(), resolve(all.result));
        };
      });
    });

  await page.reload();
  await openTab(page, 'history');
  await expect(row.locator('.play-duration')).toHaveText('1h 23m');
  await expect(row.locator('img').first()).toHaveAttribute('src', /^http/);
  await expect.poll(storedPosters).toContain('mock-machine-id|movie|Here Today');

  deleted = true;
  await page.reload();
  await openTab(page, 'history');
  await expect(row.locator('.play-poster img')).toHaveAttribute('src', /^blob:/);
  const width = () => row.locator('.play-poster img').evaluate((img) => img.naturalWidth);
  await expect.poll(width).toBe(80);
  await expect(row.locator('.play-duration')).toHaveText('1h 23m');
});
