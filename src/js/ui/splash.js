// ── SPLASH ────────────────────────────────────────────────────────────────────
// The logo on an empty page while the app opens; its light breathes. boot.js
// shows it (html.fast-boot) before anything else runs, the stylesheet moves it,
// and here it leaves.

/** A slow server: open the app anyway, and let it load behind its own cards. */
const MAX_MS = 3000;

/** Never keep the user waiting for longer than MAX_MS. Called once, at startup. */
export function limitSplash() {
  setTimeout(hideSplash, MAX_MS);
}

/** Fade into the app. Does nothing the second time. */
export function hideSplash() {
  const splash = document.getElementById('splash');
  if (!splash || splash.classList.contains('is-done')) return;
  splash.addEventListener('animationend', (e) => {
    if (e.target === splash) splash.remove();
  });
  splash.classList.add('is-done');
}
