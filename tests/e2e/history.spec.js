import { readFile } from 'node:fs/promises';
import { test, expect, MOCK_URL, MOCK_TOKEN } from './fixtures.js';
import { FORMULA_TITLE } from '../mock-plex/data.js';
import { openTab } from './helpers.js';

const PAGE_SIZE = 20;

/** All history rows the mock server holds, newest first. */
async function mockHistory(request) {
  const res = await request.get(
    `${MOCK_URL}/status/sessions/history/all?X-Plex-Container-Size=10000&X-Plex-Token=${MOCK_TOKEN}`,
  );
  return (await res.json()).MediaContainer.Metadata;
}

const rows = (page) => page.locator('#historyTableBody tr');

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await openTab(page, 'history');
  await expect(rows(page)).toHaveCount(PAGE_SIZE);
});

test('pages through the history', async ({ page }) => {
  const label = page.locator('#historyPaginationLabel');
  const prev = page.locator('#btnPrevHistory');
  const next = page.locator('#btnNextHistory');

  await expect(label).toHaveText('Page 1');
  await expect(prev).toBeDisabled();
  const firstRowPage1 = await rows(page).first().textContent();

  await next.click();
  await expect(label).toHaveText('Page 2');
  await expect(prev).toBeEnabled();
  await expect(rows(page)).toHaveCount(PAGE_SIZE);
  await expect(rows(page).first()).not.toHaveText(firstRowPage1);

  await prev.click();
  await expect(label).toHaveText('Page 1');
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
  for (const user of await rows(page).locator('td:nth-child(3)').allTextContents()) {
    expect(user).toBe('alice');
  }
  await expect(page.locator('#historyPaginationLabel')).toHaveText('Page 1');
});

test('the user filter lists only people who can use the server now', async ({ page }) => {
  // mallory has history here, but plex.tv says the server isn't shared with them any more.
  const options = page.locator('#historyUserFilter option');
  await expect(options).toHaveText(['All Users', 'alice', 'Mock Owner']);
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
      'All Users',
      'alice',
      /^mallory <img/,
      'Mock Owner',
    ]);
  });
});

test('CSV export neutralises spreadsheet formulas', async ({ page, request }) => {
  // Go to the page that holds the formula title, then export it.
  const all = await mockHistory(request);
  const index = all.findIndex((r) => r.title === FORMULA_TITLE);
  expect(index).toBeGreaterThanOrEqual(0);
  const pageNumber = Math.floor(index / PAGE_SIZE) + 1;
  for (let p = 1; p < pageNumber; p++) {
    await page.locator('#btnNextHistory').click();
    await expect(page.locator('#historyPaginationLabel')).toHaveText(`Page ${p + 1}`);
  }
  await expect(rows(page)).toHaveCount(PAGE_SIZE);

  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnExportCSV').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^plexboard-history-\d{4}-\d{2}-\d{2}\.csv$/);

  const csv = await readFile(await download.path(), 'utf8');
  const lines = csv.split('\n');
  expect(lines[0]).toBe('Title,Subtitle,User,Date Watched,Duration (min),Device');
  expect(lines).toHaveLength(PAGE_SIZE + 1);
  expect(csv).toContain(`"'=HYPERLINK(""https://example.invalid"",""click"")"`);
  // No field may start with a formula character.
  expect(csv).not.toMatch(/(^|,)"[=+\-@]/m);
});
