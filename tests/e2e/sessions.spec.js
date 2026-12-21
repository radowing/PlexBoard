import { test, expect } from './fixtures.js';
import { openTab } from './helpers.js';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await openTab(page, 'sessions');
});

test('lists every active stream', async ({ page }) => {
  await expect(page.locator('#sessionsCountBadge')).toHaveText('3 Active');
  const cards = page.locator('#sessionsGrid .session-card');
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText('The Long Night');
  await expect(cards.nth(2)).toContainText('Morning Tide');
});

test('shows hostile titles and names as text', async ({ page }) => {
  const card = page.locator('#sessionsGrid .session-card').nth(1);
  await expect(card).toContainText('Show <img src=x onerror=');
  await expect(card).toContainText('mallory <img src=x');
  // The xssGuard in fixtures.js also checks no onerror handler ran.
  await expect(card.locator('img[src="x"]')).toHaveCount(0);
});

test('resolution badges read 4K and 720p', async ({ page }) => {
  const cards = page.locator('#sessionsGrid .session-card');
  await expect(cards.nth(0)).toContainText('4K');
  await expect(cards.nth(1)).toContainText('720p');
});

test('a broken avatar falls back to the initial', async ({ page }) => {
  const avatar = page.locator('#sessionsGrid .session-card').nth(1).locator('.user-avatar');
  await expect(avatar).toHaveText('m');
  await expect(avatar.locator('img')).toHaveCount(0);
});

test('progress moves between polls for a playing stream, not a paused one', async ({ page }) => {
  const bar = (i) => page.locator('#sessionsGrid .session-progress-bar').nth(i);
  const width = async (i) => parseFloat(await bar(i).evaluate((el) => el.style.width));

  const playing = await width(0);
  const paused = await width(2);
  await page.waitForTimeout(1500);
  expect(await width(0)).toBeGreaterThan(playing);
  expect(await width(2)).toBe(paused);
});
