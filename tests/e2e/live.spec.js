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
  // Notify right after a poll: the next poll is 2 s away, so a change within
  // a second can only come from the notification.
  await page.waitForResponse((res) => new URL(res.url()).pathname === '/status/sessions');
  const sent = Date.now();
  await notify(request, ['stopped']);

  await expect(page.locator('#kpiActiveStreams')).toHaveText('2', { timeout: 1500 });
  expect(Date.now() - sent).toBeLessThan(1500);
});

test('keeps polling every 2 s while the socket is open', async ({ page }) => {
  const sockets = [];
  page.on('websocket', (ws) => sockets.push(ws));
  let polls = 0;
  page.on('request', (req) => {
    if (new URL(req.url()).pathname === '/status/sessions') polls++;
  });
  await page.goto('/');
  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
  await expect.poll(() => sockets.length).toBe(1);
  const before = polls;
  await page.waitForTimeout(5000);
  expect(polls - before).toBeGreaterThanOrEqual(2);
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

/**
 * Answer with a history and with streams that the test can change.
 * @returns {{ plays: object[], sessions: { ended: boolean }, sizes: string[] }}
 *   `sizes`: how many plays each request for everyone's history asked for.
 */
async function changeableServer(page) {
  const hourAgo = Math.floor(Date.now() / 1000) - 3600;
  const plays = Array.from({ length: 30 }, (_, i) => ({
    historyKey: `/h/${i}`,
    viewedAt: hourAgo - i * 60,
    accountID: 1,
    type: 'movie',
    title: `Film ${i}`,
    ratingKey: '100',
  }));
  const sessions = { ended: false };
  const sizes = [];
  await page.route(`${MOCK_URL}/status/sessions/history/all*`, (route) => {
    const query = new URL(route.request().url()).searchParams;
    const start = Number(query.get('X-Plex-Container-Start'));
    const size = Number(query.get('X-Plex-Container-Size'));
    if (!query.has('accountID')) sizes.push(size);
    const Metadata = plays.slice(start, start + size);
    return route.fulfill({
      json: { MediaContainer: { size: Metadata.length, totalSize: plays.length, Metadata } },
    });
  });
  await page.route(`${MOCK_URL}/status/sessions`, async (route) => {
    const res = await route.fetch();
    const body = await res.json();
    if (sessions.ended) body.MediaContainer.Metadata.pop();
    await route.fulfill({ response: res, json: body });
  });
  return { plays, sessions, sizes };
}

const newPlay = () => ({
  historyKey: '/h/new',
  viewedAt: Math.floor(Date.now() / 1000),
  accountID: 1,
  type: 'movie',
  title: 'Just Watched',
  ratingKey: '100',
});
const titles = (page) => page.locator('#historyList .play-title-main');

/** Send the app to the background, or bring it back. */
const setHidden = (page, hidden) =>
  page.evaluate((value) => {
    Object.defineProperty(document, 'hidden', { value, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);

test('a play that ends joins the open History, also when Plex writes it late', async ({
  page,
  request,
}) => {
  const { plays } = await changeableServer(page);
  const sockets = [];
  page.on('websocket', (ws) => sockets.push(ws));
  await page.goto('/#history');
  await expect(titles(page).first()).toHaveText('Film 0');
  await expect.poll(() => sockets.length).toBe(1);

  await notify(request, ['stopped']);
  await page.waitForTimeout(1500);
  plays.unshift(newPlay());
  await expect(titles(page).first()).toHaveText('Just Watched', { timeout: 10_000 });
});

test('without the socket, a stream that is gone still updates History', async ({ page }) => {
  await page.routeWebSocket(/websockets\/notifications/, (ws) => ws.close());
  const { plays, sessions } = await changeableServer(page);
  await page.goto('/');
  await expect(page.locator('#kpiActiveStreams')).toHaveText('3');
  await openTab(page, 'history');
  await expect(titles(page).first()).toHaveText('Film 0');

  plays.unshift(newPlay());
  sessions.ended = true;
  await expect(titles(page).first()).toHaveText('Just Watched', { timeout: 10_000 });
});

test('History shows what ended while the app was in the background', async ({ page }) => {
  const { plays } = await changeableServer(page);
  await page.goto('/#history');
  await expect(titles(page).first()).toHaveText('Film 0');
  await page.waitForTimeout(2500); // the preload of the other tabs

  await setHidden(page, true);
  plays.unshift(newPlay());
  // The list must not blink: never dimmed, never empty.
  await page.evaluate(() => {
    const list = document.getElementById('historyList');
    window.__blinked = false;
    new MutationObserver(() => {
      if (list.classList.contains('is-stale') || !list.querySelector('.play-row'))
        window.__blinked = true;
    }).observe(list, { attributes: true, childList: true, subtree: true });
  });
  await setHidden(page, false);
  await expect(titles(page).first()).toHaveText('Just Watched');
  expect(await page.evaluate(() => window.__blinked)).toBe(false);
});

test('coming back with nothing new asks for one play only', async ({ page }) => {
  const { sizes } = await changeableServer(page);
  await page.goto('/#history');
  await expect(titles(page).first()).toHaveText('Film 0');
  await page.waitForTimeout(2500);

  sizes.length = 0;
  await setHidden(page, true);
  await setHidden(page, false);
  await page.waitForTimeout(2500);
  expect(sizes).toEqual([1]);
});
