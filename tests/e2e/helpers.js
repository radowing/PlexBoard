import { expect } from './fixtures.js';

const TABS = ['overview', 'sessions', 'history', 'stats'];

/** Open a tab by clicking whichever nav button for it is visible (sidebar or mobile bar). */
export async function openTab(page, tab) {
  await page.locator(`button[data-tab="${tab}"]:visible`).first().click();
  await expect(page.locator(`#view-${tab}`)).toHaveClass(/\bactive\b/);
}

/** Open a tab with its keyboard shortcut (1-4). */
export async function pressTab(page, tab) {
  await page.keyboard.press(String(TABS.indexOf(tab) + 1));
  await expect(page.locator(`#view-${tab}`)).toHaveClass(/\bactive\b/);
}
