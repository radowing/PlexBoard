// ── ICONS MODULE ──────────────────────────────────────────────────────────────
// Centralized SVG icons and icon-mapping logic for UI components.

/**
 * Get an SVG icon string based on the platform name.
 * @param {string} platform
 * @returns {string} SVG HTML string
 */
export function getPlatformIcon(platform) {
  const p = (platform || '').toLowerCase();

  const svgOuter = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor">';
  const svgOuterStroke =
    '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">';

  if (
    p.includes('apple') ||
    p.includes('ios') ||
    p.includes('mac') ||
    p.includes('osx') ||
    p.includes('ipad') ||
    p.includes('iphone')
  ) {
    return (
      svgOuter +
      '<path d="M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2.039-.156-3.87.974-4.61.974zM14.28 4.793c.833-1 1.39-2.39.198-3.792-1.222-.052-2.701.714-3.56 1.701-.766.857-1.429 2.286-1.221 3.663 1.35.104 2.766-.636 3.583-1.572z"/></svg>'
    );
  }

  if (p.includes('android')) {
    return (
      svgOuter +
      '<path d="M17.412 8.7184L19.262 5.5114C19.417 5.2444 19.327 4.9014 19.061 4.7464C18.795 4.5914 18.452 4.6814 18.297 4.9474L16.389 8.2524C15.035 7.6334 13.565 7.2884 12.001 7.2884C10.437 7.2884 8.966 7.6334 7.612 8.2524L5.704 4.9474C5.549 4.6814 5.206 4.5914 4.94 4.7464C4.674 4.9014 4.584 5.2444 4.739 5.5114L6.589 8.7184C3.123 10.6094 0.771 14.1814 0.533 18.4104H23.468C23.23 14.1814 20.878 10.6094 17.412 8.7184Z M8.341 15.3414C7.792 15.3414 7.353 14.9024 7.353 14.3534C7.353 13.8044 7.792 13.3654 8.341 13.3654C8.89 13.3654 9.329 13.8044 9.329 14.3534C9.329 14.9024 8.89 15.3414 8.341 15.3414Z M15.659 15.3414C15.11 15.3414 14.671 14.9024 14.671 14.3534C14.671 13.8044 15.11 13.3654 15.659 13.3654C16.208 13.3654 16.647 13.8044 16.647 14.3534C16.647 14.9024 16.208 15.3414 15.659 15.3414Z"/></svg>'
    );
  }

  if (p.includes('windows') || p.includes('win')) {
    return (
      svgOuter +
      '<path d="M0 3.449L9.75 2.1v9.451H0m10.949-9.602L24 0v11.4H10.949M0 12.6h9.75v9.451L0 20.699M10.949 12.6H24V24l-12.951-1.801"/></svg>'
    );
  }

  if (p.includes('chromecast')) {
    return (
      svgOuterStroke +
      '<path d="M2 16.1A5 5 0 0 1 5.9 20M2 12.05A9 9 0 0 1 9.95 20M2 8V6a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-6"/><circle cx="2" cy="20" r="1"/></svg>'
    );
  }

  if (p.includes('linux')) {
    return (
      svgOuterStroke +
      '<polyline points="4 17 10 11 4 5"></polyline><line x1="12" y1="19" x2="20" y2="19"></line></svg>'
    );
  }

  if (p.includes('xbox') || p.includes('playstation') || p.includes('ps4') || p.includes('ps5')) {
    return (
      svgOuterStroke +
      '<line x1="6" y1="12" x2="10" y2="12"></line><line x1="8" y1="10" x2="8" y2="14"></line><line x1="15" y1="13" x2="15.01" y2="13"></line><line x1="18" y1="11" x2="18.01" y2="11"></line><path d="M19 6H5a3 3 0 0 0-3 3v6a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3V9a3 3 0 0 0-3-3z"></path></svg>'
    );
  }

  if (
    p.includes('tv') ||
    p.includes('roku') ||
    p.includes('samsung') ||
    p.includes('lg') ||
    p.includes('tizen') ||
    p.includes('webos')
  ) {
    return (
      svgOuterStroke +
      '<rect x="2" y="7" width="20" height="15" rx="2" ry="2"></rect><polyline points="17 2 12 7 7 2"></polyline></svg>'
    );
  }

  if (
    p.includes('web') ||
    p.includes('chrome') ||
    p.includes('safari') ||
    p.includes('firefox') ||
    p.includes('edge')
  ) {
    return (
      svgOuterStroke +
      '<circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>'
    );
  }

  return (
    svgOuterStroke +
    '<rect x="2" y="3" width="20" height="14" rx="2" ry="2"></rect><line x1="8" y1="21" x2="16" y2="21"></line><line x1="12" y1="17" x2="12" y2="21"></line></svg>'
  );
}

/**
 * Get an SVG icon string based on the content type string.
 * @param {string} type
 * @param {number} size - Optional width and height (default 14)
 * @param {boolean} textMuted - Optional class for text color
 * @returns {string} SVG HTML string
 */
export function getContentIcon(type, size = 14, textMuted = false) {
  const p = (type || 'other').toLowerCase();
  const classes = textMuted ? ' class="text-muted"' : '';
  const svgOuterStroke = `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"${classes}>`;

  if (p.includes('movie')) {
    return (
      svgOuterStroke +
      '<rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"></rect><line x1="7" y1="2" x2="7" y2="22"></line><line x1="17" y1="2" x2="17" y2="22"></line><line x1="2" y1="12" x2="22" y2="12"></line><line x1="2" y1="7" x2="7" y2="7"></line><line x1="2" y1="17" x2="7" y2="17"></line><line x1="17" y1="17" x2="22" y2="17"></line><line x1="17" y1="7" x2="22" y2="7"></line></svg>'
    );
  }
  if (p.includes('tv') || p.includes('episode')) {
    return (
      svgOuterStroke +
      '<rect x="2" y="7" width="20" height="15" rx="2" ry="2"></rect><polyline points="17 2 12 7 7 2"></polyline></svg>'
    );
  }
  if (p.includes('music') || p.includes('track')) {
    return (
      svgOuterStroke +
      '<path d="M9 18V5l12-2v13"></path><circle cx="6" cy="18" r="3"></circle><circle cx="18" cy="16" r="3"></circle></svg>'
    );
  }
  // Folder for other
  return (
    svgOuterStroke +
    '<path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg>'
  );
}
