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
// app straight away, behind the splash (src/js/ui/splash.js), instead of the
// sign-in screen.
if (
  new URLSearchParams(window.location.search).has('demo') ||
  (localStorage.getItem('plexUrl') && localStorage.getItem('plexToken'))
) {
  document.documentElement.classList.add('fast-boot');
}

// The saved theme, or the system's, so that the first thing drawn has its colours.
const savedTheme = localStorage.getItem('plexboardTheme');
if (
  savedTheme === 'light' ||
  (!savedTheme && window.matchMedia('(prefers-color-scheme: light)').matches)
) {
  document.documentElement.classList.add('light-theme');
}
