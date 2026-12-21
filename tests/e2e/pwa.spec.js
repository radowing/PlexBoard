import { test, expect } from './fixtures.js';

// playwright.config.js blocks service workers; these tests need them.
test.use({ serviceWorkers: 'allow', signedIn: false });

test('the service worker precaches the app, so it opens offline', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  // The first load isn't controlled yet; the next one is.
  await page.reload();
  expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page).toHaveTitle(/PlexBoard/);
  await expect(page.locator('#btnPlexLogin')).toBeVisible();
  // Self-hosted Geist comes from the cache too.
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.fonts.check('14px "Geist Variable"'))).toBe(true);
  await context.setOffline(false);
});

test("deletes the old hand-written worker's cache", async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => caches.open('plexboard-cache-v6'));
  expect(await page.evaluate(() => caches.has('plexboard-cache-v6'))).toBe(true);

  await page.reload();
  await expect.poll(() => page.evaluate(() => caches.has('plexboard-cache-v6'))).toBe(false);
});

test('the new-version bar can be used on top of the sign-in screen', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#setupModal')).toBeVisible();
  // Show the bar as pwa.js would when an update is waiting.
  await page.evaluate(() => document.getElementById('updatePrompt').classList.remove('hidden'));
  // Playwright refuses to click an element something else covers.
  await page.locator('#btnUpdateLater').click({ timeout: 3000 });
});
