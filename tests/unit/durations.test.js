// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchDurations } from '../../src/js/api.js';
import { state } from '../../src/js/state.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

/** Requested keys, one list per request. */
let asked;

/** Answer /library/metadata/<keys> like a server that holds `items`. */
function serve(items, { lists = true } = {}) {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url) => {
      const keys = new URL(url).pathname.split('/').pop().split(',');
      asked.push(keys);
      if (!lists && keys.length > 1) return json({}, 400);
      const found = keys.filter((k) => items[k] !== undefined);
      if (found.length === 0) return json({}, 404);
      const Metadata = found.map((ratingKey) => ({ ratingKey, duration: items[ratingKey] }));
      return json({ MediaContainer: { Metadata } });
    }),
  );
}

beforeEach(() => {
  asked = [];
  state.plexUrl = 'http://plex.test';
  state.plexToken = 't';
  state.durationCache = {};
});
afterEach(() => vi.unstubAllGlobals());

describe('fetchDurations', () => {
  it('asks for many items at once, each only once', async () => {
    const items = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [i + 1, 600_000]));
    serve(items);
    await fetchDurations([...Object.keys(items), '1', '2', undefined]);
    expect(asked.map((keys) => keys.length).sort()).toEqual([20, 50, 50]);
    expect(Object.keys(state.durationCache)).toHaveLength(120);
    expect(state.durationCache['7']).toBe(600);

    await fetchDurations(Object.keys(items));
    expect(asked).toHaveLength(3); // all cached
  });

  it('reads short lengths as milliseconds too', async () => {
    serve({ 1: 95_000, 2: 30_000 });
    await fetchDurations(['1', '2']);
    expect(state.durationCache).toEqual({ 1: 95, 2: 30 });
  });

  it('remembers the ones that were deleted', async () => {
    serve({ 1: 600_000, 2: 900_000 });
    await fetchDurations(['1', '2', '3']);
    expect(state.durationCache).toEqual({ 1: 600, 2: 900, 3: null });
    expect(asked).toHaveLength(1);
  });

  it('asks one by one when the server does not take a list', async () => {
    serve({ 1: 600_000, 2: 900_000 }, { lists: false });
    await fetchDurations(['1', '2', '3']);
    expect(state.durationCache).toEqual({ 1: 600, 2: 900, 3: null });
    expect(asked).toHaveLength(4);
  });

  it('stops asking once cancelled', async () => {
    serve({ 1: 600_000 });
    await fetchDurations(['1'], () => true);
    expect(asked).toEqual([]);
  });
});
