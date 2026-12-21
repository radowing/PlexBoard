// Runs before the app module, as a classic script, so the page never flashes
// the wrong screen. It lives in its own file because the Content-Security-
// Policy (vercel.json) allows no inline scripts.

// Vercel Analytics: queue calls until /_vercel/insights/script.js loads.
window.va =
  window.va ||
  function () {
    (window.vaq = window.vaq || []).push(arguments);
  };

// With a stored sign-in, show the splash loader during the first connection
// attempt instead of the sign-in screen.
if (localStorage.getItem('plexUrl') && localStorage.getItem('plexToken')) {
  document.documentElement.classList.add('auth-precheck', 'fast-boot');
}
