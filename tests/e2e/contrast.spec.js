import AxeBuilder from '@axe-core/playwright';
import { test, expect } from './fixtures.js';
import { openTab } from './helpers.js';

// Text must be readable in both themes: axe's colour-contrast rule (WCAG AA,
// 4.5:1, or 3:1 for large text) on every tab, with the demo's data on screen.

for (const theme of ['dark', 'light']) {
  test.describe(`${theme} theme`, () => {
    test.use({ signedIn: false, colorScheme: theme });

    test('every tab has enough text contrast', async ({ page }) => {
      await page.goto('/?demo');
      await expect(page.locator('.stream-row').nth(3)).toBeVisible();
      await expect(page.locator('.poster-card').first()).toBeVisible();
      await expect(page.locator('#todayPlays')).toHaveText(/^\d+$/);

      for (const tab of ['overview', 'sessions', 'history', 'stats']) {
        await openTab(page, tab);
        if (tab === 'history') await expect(page.locator('#historyList .play-row')).toHaveCount(20);
        if (tab === 'stats') await expect(page.locator('#statsShows .rank-row')).toHaveCount(5);
        if (tab === 'sessions') await page.locator('.session-card').nth(1).click(); // the details
        // Let entrance animations finish, so colours are measured at rest.
        await page.waitForTimeout(600);

        const { violations } = await new AxeBuilder({ page })
          .withRules(['color-contrast'])
          .analyze();
        const problems = violations.flatMap((v) =>
          v.nodes.map((n) => `${tab}: ${n.target.join(' ')} - ${n.any[0]?.message}`),
        );
        expect(problems).toEqual([]);
        if (tab === 'sessions') await page.keyboard.press('Escape');
      }

      await page.locator('#statsUsers .rank-link').first().click();
      await expect(page.locator('#userRecent .recent-row').first()).toBeVisible();
      await page.waitForTimeout(600);
      const { violations } = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      expect(violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ')))).toEqual([]);
    });

    test('the dots of the delivery methods have the colours of the theme', async ({ page }) => {
      await page.goto('/?demo#sessions');
      await expect(page.locator('.session-card').nth(3)).toBeVisible();
      const colors = await page.evaluate(() => {
        const swatch = document.body.appendChild(document.createElement('i'));
        const resolve = (name) => {
          swatch.style.color = `var(${name})`;
          return getComputedStyle(swatch).color;
        };
        const dot = (method) =>
          getComputedStyle(document.querySelector(`[data-method="${method}"]`), '::before')
            .backgroundColor;
        return {
          dots: [dot('play'), dot('transcode')],
          theme: [resolve('--success-fg'), resolve('--warning-fg')],
        };
      });
      expect(colors.dots).toEqual(colors.theme);
    });

    test('the sign-in screen has enough text contrast', async ({ page }) => {
      await page.goto('/');
      await expect(page.locator('#btnPlexLogin')).toBeVisible();
      await page.waitForTimeout(600);
      const { violations } = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
      expect(violations.flatMap((v) => v.nodes.map((n) => n.target.join(' ')))).toEqual([]);
    });
  });
}
