// Takes the README's screenshots (docs/screenshots) from the demo:
//
//   npm run screenshots
//
// All of them at the same made-up moment, so that the numbers agree from one to
// the next, and from one run to the next.

import { chromium } from '@playwright/test';
import { preview } from 'vite';

/** A Monday evening; the demo's fifth stream is on. */
const MOMENT = '2026-12-21T21:31:30';
const DESKTOP = { width: 1280, height: 890, scale: 2 };
const PHONE = { width: 390, height: 664, scale: 3 };

/** `whole`: as tall as the page is, instead of one screen. */
const SHOTS = [
  { name: 'overview', address: '', ...DESKTOP },
  { name: 'overview-light', address: '', theme: 'light', ...DESKTOP },
  { name: 'sessions', address: '#sessions', ...DESKTOP },
  { name: 'history', address: '#history', ...DESKTOP },
  { name: 'stats', address: '#stats', whole: true, ...DESKTOP },
  { name: 'user', address: '#user/2', whole: true, ...DESKTOP },
  { name: 'phone-overview', address: '', ...PHONE },
  { name: 'phone-sessions', address: '#sessions', ...PHONE },
  { name: 'phone-stats-light', address: '#stats', theme: 'light', ...PHONE },
];

/** Something of each tab that is there once its data is. */
const READY = {
  '': '.poster-card img',
  '#sessions': '.session-card img',
  '#history': '.play-row img',
  '#stats': '#statsArtists .rank-row',
  '#user/2': '#userRecent .play-poster img',
};

const server = await preview({ preview: { port: 4174 } });
const browser = await chromium.launch();

async function take({ name, address, theme = 'dark', width, height, scale, whole }) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: scale,
    colorScheme: theme,
    locale: 'en-US',
    timezoneId: 'Europe/Athens',
    serviceWorkers: 'block',
  });
  const page = await context.newPage();
  await page.clock.install({ time: new Date(`${MOMENT}+02:00`) });
  await page.goto(`http://localhost:4174/?demo${address}`);
  await page.locator(READY[address]).first().waitFor();
  await page.locator('#splash').waitFor({ state: 'detached' });
  await page.evaluate(() => document.fonts.ready);
  await page.clock.runFor(5000); // two polls, and the end of every animation
  if (whole) {
    const content = await page.evaluate(() => document.querySelector('.main-content').scrollHeight);
    await page.setViewportSize({ width, height: content });
    await page.clock.runFor(1000); // the charts take their new size
  }
  await page.screenshot({ path: `docs/screenshots/${name}.png` });
  await context.close();
  console.log(name);
}

try {
  await Promise.all(SHOTS.map(take));
} finally {
  await browser.close();
  await server.close();
}
