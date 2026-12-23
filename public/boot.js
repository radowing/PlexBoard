// Runs before the app module, as a classic script, so the page never flashes
// the wrong screen. It lives in its own file because the Content-Security-
// Policy (vercel.json) allows no inline scripts.

// Vercel Analytics: queue calls until /_vercel/insights/script.js loads.
window.va =
  window.va ||
  function () {
    (window.vaq = window.vaq || []).push(arguments);
  };

// With a stored sign-in, or for the demo (?demo, see src/js/demo/demo.js), show the
// app straight away instead of the sign-in screen.
if (
  new URLSearchParams(window.location.search).has('demo') ||
  (localStorage.getItem('plexUrl') && localStorage.getItem('plexToken'))
) {
  document.documentElement.classList.add('auth-precheck', 'fast-boot');
}
