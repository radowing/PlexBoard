import { test, expect, MOCK_URL } from './fixtures.js';

/** Hold back the first answer about sessions until `release()` is called. */
async function holdSessions(page) {
  let release;
  const held = new Promise((resolve) => (release = resolve));
  await page.route(`${MOCK_URL}/status/sessions`, async (route) => {
    await held;
    await route.continue();
  });
  return release;
}

test('the splash covers the app until the first answer, then leaves', async ({ page }) => {
  const release = await holdSessions(page);
  await page.goto('/');
  await expect(page.locator('#splash')).toBeVisible();
  await expect(page.locator('#splash')).not.toHaveClass(/is-done/);

  release();
  await expect(page.locator('#splash')).toHaveCount(0);
  await expect(page.locator('.stream-row').first()).toBeVisible();
});

test('a slow server does not keep the splash up', async ({ page }) => {
  const release = await holdSessions(page);
  await page.goto('/');
  await expect(page.locator('#splash')).toBeVisible();
  await expect(page.locator('#splash')).toHaveCount(0, { timeout: 5000 });
  await expect(page.locator('#kpiActiveStreams')).toHaveText('-');
  release();
});

test('the splash gives way to the warning when the server cannot be reached', async ({ page }) => {
  await page.route(`${MOCK_URL}/status/sessions`, (route) => route.abort());
  await page.goto('/');
  await expect(page.locator('#splash')).toHaveCount(0);
  await expect(page.locator('#globalCorsWarning')).toBeVisible();
});

test.describe('signed out', () => {
  test.use({ signedIn: false });

  test('there is no splash before the sign-in screen', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('#setupCard')).toBeVisible();
    await expect(page.locator('#splash')).toBeHidden();
  });
});

test.describe('light theme', () => {
  test.use({ colorScheme: 'light' });

  test('the first thing drawn is light already', async ({ page }) => {
    // Without the app's own script: only boot.js and the stylesheet.
    await page.route('**/assets/index-*.js', (route) => route.abort());
    await page.goto('/');
    await expect(page.locator('#splash')).toBeVisible();
    await expect(page.locator('#splash')).toHaveCSS('background-color', 'rgb(250, 250, 250)');
  });
});

test.describe('reduced motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } });

  test('the circle stands still, whole', async ({ page }) => {
    const release = await holdSessions(page);
    await page.goto('/');
    await expect(page.locator('.splash-ring')).toHaveCSS('animation-name', 'none');
    release();
    await expect(page.locator('#splash')).toHaveCount(0);
  });
});
