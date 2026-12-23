import { test, expect, MOCK_URL } from './fixtures.js';
import { openTab } from './helpers.js';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
  await openTab(page, 'sessions');
});

test('lists every active stream', async ({ page }) => {
  await expect(page.locator('#sessionsSummary')).toHaveText('- 3 active, 1 transcoding, 16.3 Mbps');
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

test('says how each stream is delivered, compared with its file', async ({ page }) => {
  const delivery = page.locator('#sessionsGrid .session-delivery');
  await expect(delivery.nth(0)).toHaveText(/Direct Play\s*4K · HEVC · EAC3/);
  // The file has two versions; this session plays the 1080p one.
  await expect(delivery.nth(1)).toHaveText(/Transcode\s*1080p → 720p · HEVC → H264 · AAC/);
  await expect(delivery.nth(2)).toHaveText(/Direct Play\s*FLAC/);
});

test('says when a stream will end', async ({ page }) => {
  const endings = page.locator('#sessionsGrid .session-ending');
  await expect(endings.nth(0)).toHaveText(/^Ends \d+:\d\d/);
  await expect(endings.nth(2)).toHaveText('Paused');
});

for (const width of [320, 390, 768, 1440]) {
  test(`cards are equally tall and nothing covers anything at ${width} px`, async ({ page }) => {
    await page.route(/\/status\/sessions$/, async (route) => {
      const body = await (await route.fetch()).json();
      Object.assign(body.MediaContainer.Metadata[1], {
        grandparentTitle: 'A Very Long Name for a Show: The Second Chapter',
        title: 'Where the Stars Are Strange',
        User: { id: '99', title: 'Konstantinos Papadopoulos' },
        Player: { title: 'Samsung The Frame 55 (Living Room)', state: 'playing' },
      });
      await route.fulfill({ json: body, headers: { 'Access-Control-Allow-Origin': '*' } });
    });
    await page.setViewportSize({ width, height: 844 });
    await expect(page.locator('#sessionsGrid')).toContainText('Samsung The Frame');

    const problems = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.session-card')];
      const heights = new Set(cards.map((card) => Math.round(card.offsetHeight)));
      const found = heights.size > 1 ? [`heights: ${[...heights]}`] : [];
      // Long names may end in an ellipsis, with the whole text on hover. These may not.
      const whole = '.play-method, .session-progress-text, .session-ending, .session-bw';
      const mayBeCut =
        '.session-main-title, .session-sub-title, .session-quality, .session-username, .session-device';
      for (const card of cards) {
        const edge = card.getBoundingClientRect().right;
        const texts = [...card.querySelectorAll(`${whole}, ${mayBeCut}`)].filter((el) =>
          el.textContent.trim(),
        );
        texts.forEach((el, i) => {
          const name = el.className;
          const box = el.getBoundingClientRect();
          if (box.width < 20) found.push(`${name} has no room`);
          if (box.right > edge) found.push(`${name} leaves the card`);
          if (el.scrollWidth > el.clientWidth + 1 && el.clientWidth > 0) {
            if (el.matches(whole)) found.push(`${name} is cut off`);
            else if (el.title !== el.textContent.trim()) found.push(`${name} has no title`);
          }
          for (const other of texts.slice(i + 1)) {
            const b = other.getBoundingClientRect();
            const x = Math.min(box.right, b.right) - Math.max(box.left, b.left);
            const y = Math.min(box.bottom, b.bottom) - Math.max(box.top, b.top);
            if (x > 1 && y > 2) found.push(`${name} covers ${other.className}`);
          }
        });
      }
      return found;
    });
    expect(problems).toEqual([]);
  });
}

const details = (page) => page.locator('#sessionDialog');

test('a card opens the details, and Escape or the backdrop closes them', async ({ page }) => {
  const card = page.locator('#sessionsGrid .session-card').nth(1);
  await card.click();
  await expect(details(page)).toBeVisible();
  await expect(details(page)).toContainText('1080p HEVC → 720p H264');
  await expect(details(page)).toContainText('Show <img src=x');
  await expect(details(page)).toContainText('Remote, 4.0 Mbps');

  // It is a dialog: shortcuts for the page behind it are off.
  await page.keyboard.press('4');
  await expect(page.locator('#view-sessions')).toHaveClass(/\bactive\b/);
  await page.keyboard.press('Escape');
  await expect(details(page)).toBeHidden();

  await card.click();
  await expect(details(page)).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(details(page)).toBeHidden();
});

test('stopping a stream asks first, and sends the message', async ({ page }) => {
  await page.locator('#sessionsGrid .session-card').nth(0).click();
  const stop = details(page).getByRole('button', { name: 'Stop playback' });
  await stop.click();
  await details(page).getByLabel('Message for').fill('Bedtime & lights out');

  // From now on the server no longer reports the session.
  await page.route(/\/status\/sessions$/, async (route) => {
    const body = await (await route.fetch()).json();
    body.MediaContainer.Metadata.shift();
    await route.fulfill({ json: body, headers: { 'Access-Control-Allow-Origin': '*' } });
  });
  const request = page.waitForRequest(/\/status\/sessions\/terminate/);
  await stop.click();
  const url = new URL((await request).url());
  expect(url.searchParams.get('sessionId')).toBe('session-1');
  expect(url.searchParams.get('reason')).toBe('Bedtime & lights out');
  expect(url.search).not.toContain('Token');

  await expect(details(page)).toBeHidden();
  await expect(page.locator('#sessionsGrid .session-card')).toHaveCount(2);
});

test('says why when Plex refuses to stop a stream', async ({ page }) => {
  await page.route(`${MOCK_URL}/status/sessions/terminate*`, (route) =>
    route.fulfill({ status: 403, headers: { 'Access-Control-Allow-Origin': '*' } }),
  );
  await page.locator('#sessionsGrid .session-card').nth(0).click();
  const stop = details(page).getByRole('button', { name: 'Stop playback' });
  await stop.click();
  await stop.click();
  await expect(details(page).getByRole('alert')).toContainText('Plex Pass');
  await expect(stop).toBeEnabled();
  await expect(page.locator('#setupModal')).toBeHidden(); // not signed out
});

test('the details lead to the history of the user', async ({ page }) => {
  await page.locator('#sessionsGrid .session-card').nth(2).click();
  await details(page).getByRole('button', { name: 'Watch history' }).click();
  await expect(details(page)).toBeHidden();
  await expect(page.locator('#view-history')).toHaveClass(/\bactive\b/);
  await expect(page.locator('#historyUserFilter')).toHaveValue('2');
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

test('progress never steps back while Plex repeats an old position', async ({ page }) => {
  // The mock's position never changes, like a player between two reports.
  const bar = page.locator('#sessionsGrid .session-progress-bar').first();
  const widths = await bar.evaluate(async (el) => {
    const seen = [];
    for (let i = 0; i < 40; i++) {
      seen.push(parseFloat(el.style.width));
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    return seen;
  });
  expect(widths).toEqual([...widths].sort((a, b) => a - b));
  expect(widths.at(-1)).toBeGreaterThan(widths[0]);
});

test('the device is under the title, and its line at the edge of the poster', async ({ page }) => {
  const cards = page.locator('#sessionsGrid .session-card');
  await expect(cards).toHaveCount(3);
  const offsets = await cards.evaluateAll((els) =>
    els.map((card) => {
      const boxOf = (part) => card.querySelector(part).getBoundingClientRect();
      const device = card.querySelector('.session-device');
      const style = getComputedStyle(device);
      const lineEnd = device.getBoundingClientRect().left + parseFloat(style.borderLeftWidth);
      const text = lineEnd + parseFloat(style.paddingLeft);
      return [
        lineEnd - boxOf('.session-thumb-col').right,
        text - boxOf('.session-main-title').left,
      ].map((offset) => Math.abs(Math.round(offset * 10) / 10));
    }),
  );
  expect(offsets).toEqual(Array(3).fill([0, 0]));
});
