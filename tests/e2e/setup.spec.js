import { test, expect } from './fixtures.js';

test.describe('signed out', () => {
  test.use({ signedIn: false });

  test('shows the sign-in screen', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#setupModal')).toBeVisible();
    await expect(page.locator('#btnPlexLogin')).toBeVisible();
    await expect(page.locator('#app')).toBeHidden();
  });

  test('connection help names this page as the allowed origin', async ({ page }) => {
    await page.goto('/');
    const origin = new URL(page.url()).origin;
    const codes = page.locator('code[data-page-origin]');
    await expect(codes.first()).toHaveText(origin);
  });
});
