import { test, expect, MOCK_URL } from './fixtures.js';
import { openTab } from './helpers.js';

const notify = (request, states) =>
  request.post(`${MOCK_URL}/__mock/notify`, {
    data: {
      NotificationContainer: {
        type: 'playing',
        PlaySessionStateNotification: states.map((state) => ({ sessionKey: '3', state })),
      },
    },
  });

test('a Plex notification refreshes sessions without waiting for a poll', async ({
  page,
  request,
}) => {
  const sockets = [];
  page.on('websocket', (ws) => sockets.push(ws.url()));
  await page.goto('/');
  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
  await expect.poll(() => sockets.length).toBe(1);
  // Token in the socket URL: browsers can't send headers on a WebSocket.
  expect(sockets[0]).toMatch(
    /^ws:\/\/127\.0\.0\.1:32400\/:\/websockets\/notifications\?X-Plex-Token=/,
  );

  // alice stops listening: from now on the server reports two sessions.
  await page.route(`${MOCK_URL}/status/sessions*`, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    body.MediaContainer.Metadata = body.MediaContainer.Metadata.slice(0, 2);
    body.MediaContainer.size = 2;
    await route.fulfill({ response: res, json: body });
  });
  // Prove the page is in 10 s mode: no poll during a quiet 3 s window, so the
  // update below can only come from the notification.
  let polls = 0;
  const countPolls = (req) => {
    if (new URL(req.url()).pathname === '/status/sessions') polls++;
  };
  await page.waitForTimeout(500);
  page.on('request', countPolls);
  await page.waitForTimeout(3000);
  expect(polls).toBe(0);

  await notify(request, ['stopped']);

  await expect(page.locator('#kpiActiveStreams')).toHaveText('2', { timeout: 2000 });
  expect(polls).toBe(1);
});

test('polls every 10 s while the socket is open', async ({ page }) => {
  let polls = 0;
  page.on('request', (req) => {
    if (
      req.url().startsWith(`${MOCK_URL}/status/sessions?`) ||
      req.url() === `${MOCK_URL}/status/sessions`
    )
      polls++;
  });
  await page.goto('/');
  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
  await page.waitForTimeout(1000); // socket open
  const before = polls;
  await page.waitForTimeout(5000);
  expect(polls - before).toBeLessThanOrEqual(1);
});

test('without the socket, it keeps polling every 2 s', async ({ page }) => {
  await page.routeWebSocket(/websockets\/notifications/, (ws) => ws.close());
  let polls = 0;
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === '/status/sessions') polls++;
  });
  await page.goto('/');
  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
  const before = polls;
  await page.waitForTimeout(5000);
  expect(polls - before).toBeGreaterThanOrEqual(2);
});

test('a stopped play reloads the open History tab', async ({ page, request }) => {
  await page.goto('/');
  await openTab(page, 'history');
  await expect(page.locator('#historyTableBody tr')).toHaveCount(20);
  await page.waitForTimeout(500);

  const reload = page.waitForRequest((req) =>
    new URL(req.url()).pathname.endsWith('/status/sessions/history/all'),
  );
  await notify(request, ['stopped']);
  await reload;
});
