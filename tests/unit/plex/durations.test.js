// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  fetchDurations,
  fetchMissingDurations,
  getItemDuration,
  rememberSessionLengths,
} from '../../../src/js/plex/api.js';
import { state } from '../../../src/js/state.js';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status });

const plays = (...keys) => keys.map((ratingKey) => ({ ratingKey }));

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
  state.connectionStatus = 'connected';
  state.plexUrl = 'http://plex.test';
  state.plexToken = 't';
  state.durationCache = {};
  state.lengthKeys = {};
});
afterEach(() => vi.unstubAllGlobals());

describe('fetchDurations', () => {
  it('asks for many items at once, each only once', async () => {
    const items = Object.fromEntries(Array.from({ length: 120 }, (_, i) => [i + 1, 600_000]));
    serve(items);
    await fetchDurations(plays(...Object.keys(items), '1', '2', undefined));
    expect(asked.map((keys) => keys.length).sort()).toEqual([20, 50, 50]);
    expect(Object.keys(state.durationCache)).toHaveLength(120);
    expect(state.durationCache['7']).toBe(600);

    await fetchDurations(plays(...Object.keys(items)));
    expect(asked).toHaveLength(3); // all cached
  });

  it('reads short lengths as milliseconds too', async () => {
    serve({ 1: 95_000, 2: 30_000 });
    await fetchDurations(plays('1', '2'));
    expect(state.durationCache).toEqual({ 1: 95, 2: 30 });
  });

  it('remembers the ones that were deleted', async () => {
    serve({ 1: 600_000, 2: 900_000 });
    await fetchDurations(plays('1', '2', '3'));
    expect(state.durationCache).toEqual({ 1: 600, 2: 900, 3: null });
    expect(asked).toHaveLength(1);
  });

  it('asks one by one when the server does not take a list', async () => {
    serve({ 1: 600_000, 2: 900_000 }, { lists: false });
    await fetchDurations(plays('1', '2', '3'));
    expect(state.durationCache).toEqual({ 1: 600, 2: 900, 3: null });
    expect(asked).toHaveLength(4);
  });

  it('stops asking once cancelled', async () => {
    serve({ 1: 600_000 });
    await fetchDurations(plays('1'), () => true);
    expect(asked).toEqual([]);
  });

  const episode = (ratingKey, show = '50') => ({
    ratingKey,
    type: 'episode',
    grandparentRatingKey: show,
    grandparentTitle: `Show ${show}`,
  });

  it('counts a deleted episode as long as the others of its show', async () => {
    serve({ 1: 1_200_000, 2: 1_400_000, 50: 3_600_000 });
    await fetchDurations(['1', '2', '3'].map((key) => episode(key)));
    expect(getItemDuration(episode('3'))).toBe(1300);
    expect(asked).toHaveLength(1); // no need to ask for the show
  });

  it('asks a show for its usual length when none of its episodes are left', async () => {
    serve({ 50: 1_500_000 });
    await fetchDurations([episode('1'), episode('2')]);
    expect(getItemDuration(episode('1'))).toBe(1500);
    const requests = asked.length;
    await fetchDurations([episode('1'), episode('2')]);
    expect(asked).toHaveLength(requests); // once
  });

  it('keeps the real length of what was played after it is deleted', async () => {
    serve({});
    const film = { ratingKey: '900', type: 'movie', title: 'Film', duration: 5_000_000 };
    rememberSessionLengths([film]);
    const play = { ratingKey: '900', type: 'movie', title: 'Film' };
    await fetchDurations([play]);
    await fetchMissingDurations(['900'], true); // History asks for more than the length
    expect(asked).toEqual([['900']]);
    expect(getItemDuration(play)).toBe(5000);
    // Added again and deleted, it had another key.
    expect(getItemDuration({ ...play, ratingKey: '901' })).toBe(5000);
  });
});
