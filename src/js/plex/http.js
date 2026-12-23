// ── HTTP CLIENT ───────────────────────────────────────────────────────────────
// Every request to the Plex server and plex.tv goes through plexRequest():
//
// - the token travels in the X-Plex-Token header, never in the URL (URLs end
//   up in logs, history and Referer headers). Only <img> URLs, which can't send
//   headers, carry it: build those with imageUrl();
// - a timeout aborts requests that hang (10 s by default);
// - identical GETs that are still running share one request;
// - GETs are retried with backoff on network errors, 429 and 5xx;
// - a non-2xx answer throws PlexHttpError, so callers handle one kind of error;
// - with expireOn401, a 401 emits 'unauthorized' (main.js signs the user out).
//
// In the demo (state.demo, see demo.js) requests and image URLs are answered
// by the demo server in the page instead of the network.

import { state } from '../state.js';
import { emit } from '../events.js';
import { getOrCreateClientIdentifier } from './clientId.js';

export const PLEX_TV = 'https://plex.tv';
const DEFAULT_TIMEOUT_MS = 10_000;
const RETRY_BASE_MS = 400;

/** A request that reached the server and got a non-2xx answer. */
export class PlexHttpError extends Error {
  /**
   * @param {number} status
   * @param {string} url - Without query string, so no secrets end up in logs.
   */
  constructor(status, url) {
    super(`HTTP ${status} from ${url}`);
    this.name = 'PlexHttpError';
    this.status = status;
  }
}

/** Headers Plex expects from every client. */
export function plexHeaders(token) {
  const headers = {
    Accept: 'application/json',
    'X-Plex-Client-Identifier': getOrCreateClientIdentifier(),
    'X-Plex-Product': 'PlexBoard',
    'X-Plex-Version': '1.0.0',
  };
  if (token) headers['X-Plex-Token'] = token;
  return headers;
}

/** @type {Map<string, Promise<any>>} GETs in flight, keyed by token + URL. */
const inFlight = new Map();

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Abort when any of the signals aborts (AbortSignal.any where available). */
function anySignal(signals) {
  const list = signals.filter(Boolean);
  if (list.length === 1) return list[0];
  if (AbortSignal.any) return AbortSignal.any(list);
  const controller = new AbortController();
  for (const s of list) {
    if (s.aborted) return AbortSignal.abort(s.reason);
    s.addEventListener('abort', () => controller.abort(s.reason), { once: true });
  }
  return controller.signal;
}

/** The URL without its query string, for error messages. */
const bareUrl = (url) => url.split('?')[0];

/**
 * @typedef {object} RequestOptions
 * @property {string} [method]       - Default 'GET'.
 * @property {string} [token]        - Sent as X-Plex-Token.
 * @property {object} [headers]      - Extra headers (override the defaults).
 * @property {any}    [body]         - Sent as JSON.
 * @property {'json'|'text'|'blob'|'none'} [responseType] - Default 'json'.
 * @property {number} [timeoutMs]    - Default 10 000.
 * @property {number} [retries]      - Extra attempts; default 2 for GET, 0 otherwise.
 * @property {AbortSignal} [signal]  - Caller's own abort signal.
 * @property {boolean} [expireOn401] - Emit 'unauthorized' on a 401.
 */

/**
 * Make a request and return the parsed body.
 * @param {string} url
 * @param {RequestOptions} [options]
 */
export function plexRequest(url, options = {}) {
  const method = options.method || 'GET';
  // Share a running GET, unless the caller wants to abort it on their own.
  const key =
    method === 'GET' && !options.signal
      ? `${options.token || ''} ${options.responseType || 'json'} ${url}`
      : null;
  if (key && inFlight.has(key)) return inFlight.get(key);

  const promise = send(url, method, options);
  if (key) {
    inFlight.set(key, promise);
    promise.then(
      () => inFlight.delete(key),
      () => inFlight.delete(key),
    );
  }
  return promise;
}

async function send(url, method, options) {
  const {
    token,
    headers = {},
    body,
    responseType = 'json',
    timeoutMs = DEFAULT_TIMEOUT_MS,
    retries = method === 'GET' ? 2 : 0,
    signal,
    expireOn401 = false,
  } = options;

  for (let attempt = 0; ; attempt++) {
    const timeout = AbortSignal.timeout(timeoutMs);
    let res;
    try {
      res = await (state.demo ? state.demo.fetch : fetch)(url, {
        method,
        headers: {
          ...plexHeaders(token),
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: anySignal([signal, timeout]),
      });
    } catch (err) {
      // The caller aborted: don't retry. A timeout or network error: retry.
      if (signal?.aborted || attempt >= retries) throw err;
      await sleep(RETRY_BASE_MS * 2 ** attempt);
      continue;
    }

    if (res.ok) {
      if (responseType === 'none') return null;
      if (responseType === 'blob') return res.blob();
      return responseType === 'text' ? res.text() : res.json();
    }

    if (res.status === 401 && expireOn401) emit('unauthorized');
    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= retries) throw new PlexHttpError(res.status, bareUrl(url));
    await sleep(RETRY_BASE_MS * 2 ** attempt);
  }
}

/**
 * GET a path on the connected Plex server.
 * @param {string} path - e.g. '/library/sections'
 * @param {Record<string, string|number>} [params] - Query parameters.
 * @param {RequestOptions} [options]
 */
export function serverGet(path, params, options = {}) {
  return plexRequest(withParams(`${state.plexUrl}${path}`, params), {
    token: state.plexToken,
    ...options,
  });
}

/**
 * Request a path on plex.tv with the signed-in user's token.
 * @param {string} path - e.g. '/api/v2/user'
 * @param {RequestOptions} [options]
 */
export function plexTvRequest(path, options = {}) {
  return plexRequest(`${PLEX_TV}${path}`, {
    token: localStorage.getItem('plexUserToken') || state.plexToken,
    ...options,
  });
}

/**
 * URL for an <img> on the Plex server. Images can't send headers, so this is
 * the one place the token goes in a URL.
 * @param {string} path
 * @param {Record<string, string|number>} [params]
 */
export function imageUrl(path, params) {
  if (state.demo) return state.demo.imageUrl(path, params);
  return withParams(`${state.plexUrl}${path}`, { ...params, 'X-Plex-Token': state.plexToken });
}

/** Append query parameters to a URL. */
export function withParams(url, params) {
  if (!params) return url;
  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') query.set(k, String(v));
  }
  const qs = query.toString();
  if (!qs) return url;
  return `${url}${url.includes('?') ? '&' : '?'}${qs}`;
}
