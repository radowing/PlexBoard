import { test as base, expect } from '@playwright/test';
import { MOCK_TOKEN, PLEX_TV_HOME_XML, PLEX_TV_USERS_XML } from '../mock-plex/data.js';

export { expect };

export const MOCK_URL = 'http://127.0.0.1:32400';
export { MOCK_TOKEN };

/**
 * Fixtures:
 * - every page gets plex.tv stubbed and every other outside request blocked;
 * - `signedIn: true` (the default) stores the mock server's URL and token
 *   before the page loads, as if the user had signed in. Set it to false with
 *   test.use({ signedIn: false }) to start at the setup screen.
 * - every test fails if a hostile string in the mock data ran, if the
 *   Content-Security-Policy blocked anything, or on an uncaught page error.
 */
export const test = base.extend({
  signedIn: [true, { option: true }],

  context: async ({ context, signedIn }, use) => {
    await context.route(
      (url) => !['localhost', '127.0.0.1'].includes(url.hostname),
      (route) => {
        const url = new URL(route.request().url());
        if (url.hostname === 'plex.tv' && url.pathname === '/api/v2/user') {
          return route.fulfill({ json: { friendly_name: 'Mock Owner' } });
        }
        if (url.hostname === 'plex.tv' && url.pathname === '/api/users') {
          return route.fulfill({ body: PLEX_TV_USERS_XML, contentType: 'application/xml' });
        }
        if (url.hostname === 'plex.tv' && url.pathname === '/api/home/users') {
          return route.fulfill({ body: PLEX_TV_HOME_XML, contentType: 'application/xml' });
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
    // The preview server sends the production Content-Security-Policy
    // (vercel.json); anything it blocks fails the test.
    await page.addInitScript(() => {
      window.__csp = [];
      document.addEventListener('securitypolicyviolation', (e) =>
        window.__csp.push(`${e.effectiveDirective} ${e.blockedURI}`),
      );
    });
    await use(page);
    // A poll can still be on its way through a test's own route.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    expect(await page.evaluate(() => window.__csp || [])).toEqual([]);
    expect(errors, 'uncaught errors on the page').toEqual([]);
  },
});
