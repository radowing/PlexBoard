import { test as base, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';
import { MOCK_TOKEN } from '../mock-plex/data.js';

export { expect };

export const MOCK_URL = 'http://127.0.0.1:32400';
export { MOCK_TOKEN };

// The same build jsDelivr serves (chart.js's "jsdelivr" field); not in its exports map.
const CHART_JS = fileURLToPath(
  new URL('../../node_modules/chart.js/dist/chart.umd.min.js', import.meta.url),
);

/**
 * Fixtures:
 * - every page gets plex.tv stubbed, Chart.js served from npm instead of the
 *   CDN, and every other outside request blocked;
 * - `signedIn: true` (the default) stores the mock server's URL and token
 *   before the page loads, as if the user had signed in. Set it to false with
 *   test.use({ signedIn: false }) to start at the setup screen.
 * - `xssGuard` fails the test if any hostile string in the mock data ran.
 */
export const test = base.extend({
  signedIn: [true, { option: true }],

  context: async ({ context, signedIn }, use) => {
    await context.route(
      (url) => !['localhost', '127.0.0.1'].includes(url.hostname),
      (route) => {
        const url = new URL(route.request().url());
        if (url.hostname === 'cdn.jsdelivr.net' && url.pathname.includes('chart.js')) {
          return route.fulfill({ path: CHART_JS, contentType: 'application/javascript' });
        }
        if (url.hostname === 'plex.tv' && url.pathname === '/api/v2/user') {
          return route.fulfill({ json: { friendly_name: 'Mock Owner' } });
        }
        return route.abort('blockedbyclient');
      },
    );

    if (signedIn) {
      // Seed once per tab, so a test that signs out and reloads stays signed out.
      await context.addInitScript(
        ({ url, token }) => {
          if (sessionStorage.getItem('e2eSeeded')) return;
          sessionStorage.setItem('e2eSeeded', '1');
          localStorage.setItem('plexUrl', url);
          localStorage.setItem('plexToken', token);
          localStorage.setItem('plexServerName', 'Mock Server');
          localStorage.setItem('plexServerVersion', '1.41.3.9314');
        },
        { url: MOCK_URL, token: MOCK_TOKEN },
      );
    }

    await use(context);
  },

  page: async ({ page }, use) => {
    const errors = [];
    page.on('pageerror', (err) => errors.push(err));
    await use(page);
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    expect(errors, 'uncaught errors on the page').toEqual([]);
  },
});
