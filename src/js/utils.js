// ── Pure utility functions (no shared state) ─────────────────────────────────
// These helpers are stateless and can be imported anywhere.

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/**
 * Escape a value for safe interpolation into HTML text or a quoted attribute.
 * Every string that comes from Plex (titles, user names, device names, library
 * names, image paths) must pass through this before it reaches innerHTML.
 * @param {*} value
 * @returns {string}
 */
export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, ch => HTML_ESCAPES[ch]);
}

/**
 * Calendar-day key ("YYYY-MM-DD") in the browser's local time zone.
 * Use this, not toISOString(), whenever days are shown to the user:
 * toISOString() is UTC and shifts evening plays onto the next day.
 * @param {Date} date
 * @returns {string}
 */
export function localDateKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Format a Plex resolution value for a badge.
 * Plex reports "4k", "sd", "1080", "720p" or a number; this yields
 * "4K", "SD", "1080p", "720p".
 * @param {string|number} resolution
 * @returns {string}
 */
export function formatResolution(resolution) {
  if (resolution === null || resolution === undefined || resolution === '') return '';
  const r = String(resolution).trim().toLowerCase().replace(/p$/, '');
  if (/^\d+$/.test(r)) return `${r}p`;
  return r.toUpperCase();
}

/**
 * Format a relative timestamp ("Just now", "3m ago", "Yesterday", etc.)
 * @param {number} epochSeconds
 * @returns {string}
 */
export function formatRelativeTime(epochSeconds) {
  if (!epochSeconds) return '-';
  const ms = epochSeconds * 1000;
  const now = Date.now();
  const diff = now - ms;
  const sec = 1000;
  const min = 60 * sec;
  const hr = 60 * min;
  const day = 24 * hr;

  if (diff < min) return 'Just now';
  if (diff < hr) return `${Math.floor(diff / min)}m ago`;
  if (diff < day) return `${Math.floor(diff / hr)}h ago`;
  if (diff < 2 * day) return 'Yesterday';

  return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

/**
 * Format a duration value into a human-readable string ("1h 23m", "45m", "8s").
 * @param {number} value
 * @param {'auto'|'ms'|'sec'} inputUnit
 * @returns {string}
 */
export function formatDuration(value, inputUnit = 'auto') {
  if (!value) return '0s';
  let seconds = value;
  if (inputUnit === 'ms') {
    seconds = Math.floor(value / 1000);
  } else if (inputUnit === 'sec') {
    seconds = Math.floor(value);
  } else if (value > 100000) {
    // Fallback auto-detection if unit is unspecified
    seconds = Math.floor(value / 1000);
  }

  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);

  if (h > 0) {
    return `${h}h ${m}m`;
  }
  if (m > 0) {
    return `${m}m`;
  }
  return `${s}s`;
}

/**
 * Format total seconds into a human-friendly string for Stats KPIs.
 * @param {number} totalSec
 * @returns {string}
 */
export function formatStatsDuration(totalSec) {
  if (!totalSec || totalSec <= 0) return '0m';
  const days  = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins  = Math.floor((totalSec % 3600) / 60);
  if (days > 0)  return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

/**
 * Normalize raw Plex platform strings into human-readable labels.
 * Some clients (e.g. Plezy) are built with Flutter and report
 * platform = "Flutter" instead of the actual OS. We detect these
 * by matching the product/app name and derive a better label.
 *
 * @param {string} platform  - raw platform string from Plex API (d.platform / r.platform)
 * @param {string} [product] - product/app name from Plex API (d.product / Player.product)
 * @param {string} [name]    - device name from Plex API (d.name)
 * @returns {string} Normalized, display-ready platform label
 */
export function normalizePlatform(platform, product, name) {
  const p  = (platform || '').trim();
  const pr = (product  || '').trim();
  const nm = (name     || '').trim();

  // ── Framework-based clients ──────────────────────────────────────────────
  // These report the framework name as platform instead of the real OS.
  // We detect them by product/app name and map to a friendlier label.
  const frameworkPlatforms = ['flutter', 'react native', 'electron', 'capacitor', 'cordova', 'xamarin'];
  const isFramework = frameworkPlatforms.includes(p.toLowerCase());

  if (isFramework) {
    // Known Flutter / cross-platform Plex clients
    const knownClients = {
      'plezy'     : 'Plezy',
      'plexamp'   : 'Plexamp',
      'infuse'    : 'Infuse',
      'vidhub'    : 'VidHub',
      'plex arc'  : 'Plex Arc',
    };

    const prLower = pr.toLowerCase();
    const nmLower = nm.toLowerCase();

    for (const [key, label] of Object.entries(knownClients)) {
      if (prLower.includes(key) || nmLower.includes(key)) {
        return label;
      }
    }

    // Fallback: use product name if we have one, otherwise keep framework name
    return pr || p || 'Unknown';
  }

  // ── Standard OS / platform normalization ─────────────────────────────────
  const canonicalMap = {
    'android'       : 'Android',
    'ios'           : 'iOS',
    'tvos'          : 'tvOS',
    'macos'         : 'macOS',
    'osx'           : 'macOS',
    'mac os x'      : 'macOS',
    'windows'       : 'Windows',
    'linux'         : 'Linux',
    'chrome'        : 'Chrome',
    'chromecast'    : 'Chromecast',
    'roku'          : 'Roku',
    'firetv'        : 'Fire TV',
    'amazon'        : 'Fire TV',
    'androidtv'     : 'Android TV',
    'android tv'    : 'Android TV',
    'appletv'       : 'Apple TV',
    'apple tv'      : 'Apple TV',
    'samsung'       : 'Samsung TV',
    'lg'            : 'LG TV',
    'playstation'   : 'PlayStation',
    'xbox'          : 'Xbox',
    'webos'         : 'LG TV',
    'tizen'         : 'Samsung TV',
    'unknown platform': 'Unknown',
    'unknown'       : 'Unknown',
  };

  const pLower = p.toLowerCase();
  if (canonicalMap[pLower]) return canonicalMap[pLower];

  // If nothing matched, capitalise the first letter of the raw value
  return p ? (p.charAt(0).toUpperCase() + p.slice(1)) : 'Unknown';
}

