// ── CURRENT ACCOUNTS ──────────────────────────────────────────────────────────
// The server's /accounts list keeps every account that ever played something,
// including people the server is no longer shared with. plex.tv knows who can
// use the server now; this reads its answer.

/** Account ID of the server owner on the server itself. */
export const OWNER_ACCOUNT_ID = '1';

/**
 * Read plex.tv's `/api/users` answer (XML) and return the IDs of the accounts
 * that can use the server `machineId` now: Plex Home members, and friends the
 * server is shared with (invites still pending don't count). The owner is
 * always included.
 *
 * Returns null when the answer can't be read, so the caller can fall back to
 * listing every account rather than hiding people by mistake.
 *
 * @param {string} xml - Body of GET https://plex.tv/api/users
 * @param {string} machineId - The server's machineIdentifier
 * @returns {Set<string>|null}
 */
export function parseCurrentAccountIds(xml, machineId) {
  if (!xml || !machineId) return null;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const root = doc.documentElement;
  if (
    !root ||
    root.nodeName !== 'MediaContainer' ||
    doc.getElementsByTagName('parsererror').length
  ) {
    return null;
  }

  const ids = new Set([OWNER_ACCOUNT_ID]);
  for (const user of root.getElementsByTagName('User')) {
    const id = user.getAttribute('id');
    if (!id) continue;
    const isHomeMember = user.getAttribute('home') === '1';
    const hasThisServer = [...user.getElementsByTagName('Server')].some(
      (server) =>
        server.getAttribute('machineIdentifier') === machineId &&
        server.getAttribute('pending') !== '1',
    );
    if (isHomeMember || hasThisServer) ids.add(id);
  }
  return ids;
}
