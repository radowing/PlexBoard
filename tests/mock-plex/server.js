// A small fake Plex Media Server for local checks and the e2e tests.
//
//   npm run mock                 # http://127.0.0.1:32400, token "mock-token"
//   PORT=32401 SLOW_MS=3000 npm run mock
//
// Live updates: the app's websocket to /:/websockets/notifications gets
// whatever is POSTed (as JSON) to /__mock/notify, e.g.
//   {"NotificationContainer":{"type":"playing","PlaySessionStateNotification":[{"state":"stopped"}]}}
//
// Then open the app with localStorage.plexUrl = 'http://127.0.0.1:32400' and
// localStorage.plexToken = 'mock-token' (the e2e fixtures do this).
// It answers only what PlexBoard asks for, in Plex's JSON shape, with CORS
// open to any origin. A wrong or missing token gets 401, like Plex.

import http from 'node:http';
import { WebSocketServer } from 'ws';
import { fileURLToPath } from 'node:url';
import {
  MOCK_TOKEN,
  MACHINE_ID,
  ACCOUNTS,
  DEVICES,
  LIBRARIES,
  buildHistory,
  buildRecentlyAdded,
  buildSessions,
  lookupMetadata,
} from './data.js';

// 1x1 transparent PNG, for thumbnails and avatars.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64',
);

/**
 * Start the mock server.
 * @param {{ port?: number, host?: string, slowMs?: number }} [options]
 *   slowMs delays /status/sessions, to check that polls never overlap.
 * @returns {Promise<http.Server>}
 */
export function startMockPlex({ port = 32400, host = '127.0.0.1', slowMs = 0 } = {}) {
  const origin = `http://${host}:${port}`;
  const history = buildHistory(Math.floor(Date.now() / 1000));

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, origin);
    const path = url.pathname;

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader(
      'Access-Control-Allow-Headers',
      req.headers['access-control-request-headers'] || '*',
    );
    res.setHeader('Access-Control-Expose-Headers', '*');

    if (req.method === 'OPTIONS') {
      res.writeHead(204).end();
      return;
    }

    // Test hook: push a notification to every open websocket.
    if (path === '/__mock/notify' && req.method === 'POST') {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        for (const client of sockets.clients) client.send(body);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ sent: sockets.clients.size }));
      });
      return;
    }

    const json = (body, status = 200) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const container = (fields) => json({ MediaContainer: fields });

    // Images load through <img>, which can't send headers: token in the URL.
    if (path.startsWith('/avatar/')) {
      if (path === '/avatar/missing.png') return json({ error: 'not found' }, 404);
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(PNG);
    }

    const token = req.headers['x-plex-token'] || url.searchParams.get('X-Plex-Token');
    if (token !== MOCK_TOKEN) {
      return json({ errors: [{ code: 401, message: 'Unauthorized' }] }, 401);
    }

    if (path === '/photo/:/transcode') {
      // Like Plex, fail when the source image doesn't exist.
      if ((url.searchParams.get('url') || '').includes('missing')) return json({}, 404);
      res.writeHead(200, { 'Content-Type': 'image/png' });
      return res.end(PNG);
    }

    if (path === '/' || path === '/identity') {
      return container({
        friendlyName: 'Mock Server',
        version: '1.41.3.9314',
        machineIdentifier: MACHINE_ID,
      });
    }

    if (path === '/status/sessions') {
      const sessions = buildSessions(origin);
      const send = () => container({ size: sessions.length, Metadata: sessions });
      return slowMs ? setTimeout(send, slowMs) : send();
    }

    // Accepted, but nothing stops: the server is shared by tests that run together.
    if (path === '/status/sessions/terminate') {
      return json({}, url.searchParams.get('sessionId') ? 200 : 400);
    }

    if (path === '/status/sessions/history/all') {
      const start = parseInt(url.searchParams.get('X-Plex-Container-Start') || '0', 10);
      const size = parseInt(url.searchParams.get('X-Plex-Container-Size') || '50', 10);
      const accountID = url.searchParams.get('accountID');
      const rows = accountID ? history.filter((r) => String(r.accountID) === accountID) : history;
      const page = rows.slice(start, start + size);
      return container({
        size: page.length,
        totalSize: rows.length,
        offset: start,
        Metadata: page,
      });
    }

    if (path === '/library/recentlyAdded') {
      const items = buildRecentlyAdded(Math.floor(Date.now() / 1000));
      const size = parseInt(url.searchParams.get('X-Plex-Container-Size') || '50', 10);
      const page = items.slice(0, size);
      return container({ size: page.length, totalSize: items.length, Metadata: page });
    }

    if (path === '/library/sections') {
      return container({
        size: LIBRARIES.length,
        Directory: LIBRARIES.map(({ key, title, type }) => ({
          key,
          title,
          type,
          scannedAt: Math.floor(Date.now() / 1000) - 3600,
        })),
      });
    }

    let m = path.match(/^\/library\/sections\/([^/]+)\/(all|refresh)$/);
    if (m) {
      const lib = LIBRARIES.find((l) => l.key === m[1]);
      if (!lib) return json({}, 404);
      if (m[2] === 'refresh') return json({});
      return container({ size: 0, totalSize: lib.count, Metadata: [] });
    }

    m = path.match(/^\/library\/metadata\/([^/]+)$/);
    if (m) {
      // One item, or several separated by commas: those that exist.
      const found = m[1].split(',').map(lookupMetadata).filter(Boolean);
      if (found.length === 0) return json({}, 404);
      return container({ size: found.length, Metadata: found });
    }

    if (path === '/accounts') {
      const pictures = { 1: 'owner.png', 3: 'missing.png' };
      const Account = ACCOUNTS.map((account) => ({
        ...account,
        ...(pictures[account.id] && { thumb: `${origin}/avatar/${pictures[account.id]}` }),
      }));
      return container({ size: Account.length, Account });
    }

    if (path === '/devices') {
      return container({ size: DEVICES.length, Device: DEVICES });
    }

    json({ error: `mock-plex: no route for ${path}` }, 404);
  });

  // Plex's notification socket. Like Plex, a wrong token gets 401.
  const sockets = new WebSocketServer({ noServer: true });
  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, origin);
    if (url.pathname !== '/:/websockets/notifications') return socket.destroy();
    if (url.searchParams.get('X-Plex-Token') !== MOCK_TOKEN) {
      socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
      return;
    }
    sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit('connection', ws, req));
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server));
  });
}

// Run directly: `node tests/mock-plex/server.js`.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = parseInt(process.env.PORT || '32400', 10);
  const slowMs = parseInt(process.env.SLOW_MS || '0', 10);
  startMockPlex({ port, slowMs }).then(() => {
    console.log(`mock-plex listening on http://127.0.0.1:${port} (token "${MOCK_TOKEN}")`);
  });
}
