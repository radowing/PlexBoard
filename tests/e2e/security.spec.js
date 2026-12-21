import { test, expect } from './fixtures.js';

test.use({ signedIn: false });

test('the page is served with the production security headers', async ({ page }) => {
  const res = await page.goto('/');
  const headers = res.headers();
  expect(headers['content-security-policy']).toContain("script-src 'self'");
  expect(headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(headers['referrer-policy']).toBe('no-referrer');
  expect(headers['x-content-type-options']).toBe('nosniff');
});

test('the Content-Security-Policy blocks inline script', async ({ page }) => {
  await page.goto('/');
  await page.addScriptTag({ content: 'window.__inlineRan = true;' }).catch(() => {}); // Playwright reports the blocked script as an error
  expect(await page.evaluate(() => window.__inlineRan)).toBeUndefined();
  await expect
    .poll(() => page.evaluate(() => window.__csp.some((v) => v.startsWith('script-src'))))
    .toBe(true);
  // Expected violation: clear it so the fixture's CSP check passes.
  await page.evaluate(() => (window.__csp = []));
});

test('the sign-in precheck still runs before the app (now from boot.js)', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('plexUrl', 'http://127.0.0.1:32400');
    localStorage.setItem('plexToken', 'mock-token');
  });
  await page.goto('/');
  await expect(page.locator('#app')).toBeVisible();
  const classes = await page.evaluate(() => [...document.documentElement.classList]);
  expect(classes).toEqual(expect.arrayContaining(['auth-precheck', 'fast-boot']));
  expect(await page.evaluate(() => typeof window.va)).toBe('function');
});
