// ── UPDATE PROMPT ─────────────────────────────────────────────────────────────
// A bar offering to reload when a new version of PlexBoard has been
// downloaded in the background (see pwa.js).

import { setVisible } from './shared/core.js';

/**
 * Show the "new version" bar.
 * @param {() => void} onReload - Switch to the new version (reloads the page).
 */
export function showUpdatePrompt(onReload) {
  const bar = document.getElementById('updatePrompt');
  const reload = document.getElementById('btnUpdateReload');
  const later = document.getElementById('btnUpdateLater');
  if (!bar || !reload || !later) return;

  reload.onclick = () => {
    reload.disabled = true;
    onReload();
  };
  later.onclick = () => setVisible(bar, false);
  setVisible(bar, true);
}
