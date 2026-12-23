// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  plexRequest,
  serverGet,
  imageUrl,
  withParams,
  PlexHttpError,
} from '../../../src/js/plex/http.js';
import { state } from '../../../src/js/state.js';
import { on } from '../../../src/js/events.js';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

let fetchMock;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  state.plexUrl = 'http://plex.test:32400';
  state.plexToken = 'secret-token';
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('plexRequest', () => {
  it('sends the token in a header and never in the URL', async () => {
    fetchMock.mockResolvedValue(json({ ok: 1 }));
    await serverGet('/library/sections', { a: 1 });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('http://plex.test:32400/library/sections?a=1');
    expect(url).not.toContain('secret-token');
    expect(init.headers['X-Plex-Token']).toBe('secret-token');
    expect(init.headers['X-Plex-Client-Identifier']).toMatch(/^[0-9a-f]{32}$/);
    expect(init.headers.Accept).toBe('application/json');
  });

  it('returns the parsed body, or text, or nothing', async () => {
    fetchMock.mockResolvedValueOnce(json({ MediaContainer: { size: 1 } }));
    expect(await plexRequest('http://x/a')).toEqual({ MediaContainer: { size: 1 } });

    fetchMock.mockResolvedValueOnce(new Response('<xml/>'));
    expect(await plexRequest('http://x/b', { responseType: 'text' })).toBe('<xml/>');

    fetchMock.mockResolvedValueOnce(new Response(''));
    expect(await plexRequest('http://x/c', { responseType: 'none' })).toBeNull();
  });

  it('sends a JSON body', async () => {
    fetchMock.mockResolvedValue(json({ id: 1 }));
    await plexRequest('http://x/pins', { method: 'POST', body: { strong: true } });
    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"strong":true}');
    expect(init.headers['Content-Type']).toBe('application/json');
  });

  it('throws PlexHttpError without the query string in the message', async () => {
    fetchMock.mockResolvedValue(json({}, 404));
    const err = await plexRequest('http://x/item?X-Plex-Token=leak').catch((e) => e);
    expect(err).toBeInstanceOf(PlexHttpError);
    expect(err.status).toBe(404);
    expect(err.message).not.toContain('leak');
    expect(fetchMock).toHaveBeenCalledTimes(1); // 404 is not retried
  });

  it('retries GETs on 5xx and network errors, with backoff', async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(json({}, 503))
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(json({ ok: true }));
    const promise = plexRequest('http://x/flaky');
    await vi.runAllTimersAsync();
    expect(await promise).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('gives up after the last retry', async () => {
    vi.useFakeTimers();
    fetchMock.mockResolvedValue(json({}, 500));
    const promise = plexRequest('http://x/down', { retries: 1 }).catch((e) => e);
    await vi.runAllTimersAsync();
    expect((await promise).status).toBe(500);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not retry a POST', async () => {
    fetchMock.mockResolvedValue(json({}, 500));
    await expect(plexRequest('http://x/p', { method: 'POST' })).rejects.toThrow(PlexHttpError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('shares one request between identical GETs in flight', async () => {
    let resolve;
    fetchMock.mockReturnValue(new Promise((r) => (resolve = r)));
    const a = plexRequest('http://x/same', { token: 't' });
    const b = plexRequest('http://x/same', { token: 't' });
    const c = plexRequest('http://x/same', { token: 'other' });
    resolve(json({ n: 1 }));
    expect(await a).toEqual({ n: 1 });
    expect(await b).toEqual({ n: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2); // a and b share; c has another token
    await c.catch(() => {});

    // Once finished, the next call goes out again.
    fetchMock.mockResolvedValue(json({ n: 2 }));
    expect(await plexRequest('http://x/same', { token: 't' })).toEqual({ n: 2 });
  });

  it('aborts a request that takes too long', async () => {
    fetchMock.mockImplementation(
      (url, init) =>
        new Promise((_, reject) =>
          init.signal.addEventListener('abort', () => reject(init.signal.reason)),
        ),
    );
    const err = await plexRequest('http://x/slow', { timeoutMs: 20, retries: 0 }).catch((e) => e);
    expect(err.name).toBe('TimeoutError');
  });

  it('does not retry when the caller aborts', async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation(
      (url, init) =>
        new Promise((_, reject) =>
          init.signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError'))),
        ),
    );
    const promise = plexRequest('http://x/a', { signal: controller.signal }).catch((e) => e);
    controller.abort();
    expect((await promise).name).toBe('AbortError');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("emits 'unauthorized' on a 401 only when asked to", async () => {
    const listener = vi.fn();
    const off = on('unauthorized', listener);
    fetchMock.mockResolvedValue(json({}, 401));

    await plexRequest('http://x/a').catch(() => {});
    expect(listener).not.toHaveBeenCalled();

    await plexRequest('http://x/b', { expireOn401: true }).catch(() => {});
    expect(listener).toHaveBeenCalledTimes(1);
    off();
  });
});

describe('URLs', () => {
  it('withParams skips empty values and encodes the rest', () => {
    expect(withParams('http://x/a', { b: 'c d', e: '', f: undefined, g: 0 })).toBe(
      'http://x/a?b=c+d&g=0',
    );
    expect(withParams('http://x/a?z=1', { y: 2 })).toBe('http://x/a?z=1&y=2');
    expect(withParams('http://x/a', {})).toBe('http://x/a');
  });

  it('imageUrl carries the token, because <img> cannot send headers', () => {
    const url = new URL(imageUrl('/photo/:/transcode', { url: '/library/1/thumb', width: 64 }));
    expect(url.origin).toBe('http://plex.test:32400');
    expect(url.searchParams.get('url')).toBe('/library/1/thumb');
    expect(url.searchParams.get('X-Plex-Token')).toBe('secret-token');
  });
});
