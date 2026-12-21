import { test, expect, MOCK_URL, MOCK_TOKEN } from './fixtures.js';
import { MACHINE_ID } from '../mock-plex/data.js';

test.use({ signedIn: false });

/** Stub plex.tv's PIN sign-in and server list. */
async function stubPlexTv(page, servers) {
  let polls = 0;
  await page.route('https://plex.tv/api/v2/pins', (route) =>
    route.fulfill({ json: { id: 4242, code: 'abcd' } }),
  );
  // The first poll is still waiting for the user; the second is authorised.
  await page.route('https://plex.tv/api/v2/pins/4242', (route) =>
    route.fulfill({ json: polls++ ? { id: 4242, authToken: 'user-token' } : { id: 4242 } }),
  );
  await page.route('https://plex.tv/api/v2/resources**', (route) => {
    expect(route.request().headers()['x-plex-token']).toBe('user-token');
    return route.fulfill({ json: servers });
  });
  // The sign-in popup would open app.plex.tv; give it a blank page.
  await page
    .context()
    .route('https://app.plex.tv/**', (route) =>
      route.fulfill({ body: '<title>Plex</title>', contentType: 'text/html' }),
    );
}

const mockServer = (overrides = {}) => ({
  name: 'Mock Server',
  provides: 'server',
  owned: true,
  productVersion: '1.41.3.9314',
  clientIdentifier: MACHINE_ID,
  accessToken: MOCK_TOKEN,
  connections: [
    // An address that doesn't answer, then the one that does: the fastest wins.
    { uri: 'http://127.0.0.1:9' },
    { uri: MOCK_URL },
  ],
  ...overrides,
});

test('signs in with a Plex PIN and connects to the only server', async ({ page }) => {
  await stubPlexTv(page, [mockServer(), { name: 'A player', provides: 'player' }]);
  await page.goto('/');
  await page.locator('#btnPlexLogin').click();

  await expect(page.locator('#app')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('#topBarServerName')).toHaveText('Mock Server');
  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');

  const stored = await page.evaluate(() => ({
    url: localStorage.getItem('plexUrl'),
    token: localStorage.getItem('plexToken'),
    userToken: localStorage.getItem('plexUserToken'),
    serverId: localStorage.getItem('plexServerId'),
  }));
  expect(stored).toEqual({
    url: MOCK_URL,
    token: MOCK_TOKEN,
    userToken: 'user-token',
    serverId: MACHINE_ID,
  });
});

test('lets the user choose when the account has several servers', async ({ page }) => {
  await stubPlexTv(page, [
    mockServer({
      name: 'Offline Server',
      clientIdentifier: 'other',
      connections: [{ uri: 'http://127.0.0.1:9' }],
    }),
    mockServer(),
  ]);
  await page.goto('/');
  await page.locator('#btnPlexLogin').click();

  const select = page.locator('#serverSelect');
  await expect(select).toBeVisible({ timeout: 15_000 });
  await expect(select.locator('option')).toHaveText([
    'Offline Server (v1.41.3.9314)',
    'Mock Server (v1.41.3.9314)',
  ]);
  await select.selectOption({ label: 'Mock Server (v1.41.3.9314)' });
  await page.locator('#btnConnectServer').click();

  await expect(page.locator('#app')).toBeVisible();
  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
});
