import { test, expect } from './fixtures.js';

test('connects to the stored server and fills the overview', async ({ page }) => {
  await page.goto('/');

  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#setupModal')).toBeHidden();
  await expect(page.locator('#topBarServerName')).toHaveText('Mock Server');

  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
  await expect(page.locator('#kpiTranscoding')).toHaveText('1');
  await expect(page.locator('#kpiLibraries')).toHaveText('4');
  await expect(page.locator('#kpiServerVersion')).toHaveText('1.41.3.9314');

  // 812 + 143 + 2210 + 37 items across the four libraries.
  await expect(page.locator('#lib-count-all')).toHaveText((3202).toLocaleString('en-US'));
});

test('library names are shown as text, not markup', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#lib-composition-legend')).toContainText('Home Videos <img src=x');
});
