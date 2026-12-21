# Security policy

PlexBoard keeps a Plex token in the browser, so security problems matter even though there is no backend.

## Reporting a vulnerability

Please report it privately, not in a public issue:

- use GitHub's **[Report a vulnerability](https://github.com/radowing/PlexBoard/security/advisories/new)** form (Security tab → Advisories).

Include what an attacker could do, the steps to reproduce, and the browser you used. Don't include a real Plex token or server address.

You will get an answer as soon as possible. A fix is released by deploying the `main` branch; installed copies then show "A new version of PlexBoard is ready".

## Supported versions

Only the latest version, the one on `main` and at [plexboard-app.vercel.app](https://plexboard-app.vercel.app/), gets fixes. If you host your own copy, update it from `main`.

## What is in scope

- Anything that lets data from Plex (titles, user names, device or server names) run as code in the page.
- Anything that sends the Plex token, or the user's server address, anywhere other than plex.tv and the user's own server.
- Weaknesses in the Content-Security-Policy or the other headers in `vercel.json`.

Problems in Plex Media Server or plex.tv themselves should go to [Plex](https://www.plex.tv/about/privacy-legal/).
