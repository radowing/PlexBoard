import { beforeEach, describe, expect, it, vi } from 'vitest';

const serverGet = vi.hoisted(() => vi.fn());
vi.mock('../../../src/js/plex/http.js', () => ({ serverGet }));
vi.mock('../../../src/js/plex/api.js', () => ({ getServerMachineId: async () => null }));

let plays;
let state;
let told;

/** The server's answer: `total` plays, the newest at `viewedAt`. */
const answer = (total, viewedAt) =>
  serverGet.mockResolvedValueOnce({
    MediaContainer: { totalSize: total, Metadata: total ? [{ viewedAt }] : [] },
  });

beforeEach(async () => {
  vi.resetModules();
  serverGet.mockReset();
  plays = await import('../../../src/js/data/plays.js');
  ({ state } = await import('../../../src/js/state.js'));
  state.connectionStatus = 'connected';
  told = vi.fn();
  (await import('../../../src/js/events.js')).on('newPlays', told);
});

describe('checkForNewPlays', () => {
  it('asks for one play', async () => {
    answer(5, 100);
    await plays.checkForNewPlays();
    expect(serverGet).toHaveBeenCalledOnce();
    expect(serverGet.mock.calls[0][1]).toMatchObject({ 'X-Plex-Container-Size': 1 });
  });

  it('tells about a new play once, and says nothing the first time', async () => {
    answer(5, 100);
    await plays.checkForNewPlays();
    answer(5, 100);
    await plays.checkForNewPlays();
    expect(told).not.toHaveBeenCalled();
    answer(6, 200);
    await plays.checkForNewPlays();
    answer(6, 200);
    await plays.checkForNewPlays();
    expect(told).toHaveBeenCalledOnce();
  });

  it('tells about the first play ever', async () => {
    answer(0);
    await plays.checkForNewPlays();
    answer(1, 100);
    await plays.checkForNewPlays();
    expect(told).toHaveBeenCalledOnce();
  });

  it('stays quiet when the server does not answer', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    serverGet.mockRejectedValueOnce(new Error('offline'));
    await expect(plays.checkForNewPlays()).resolves.toBe(false);
    expect(told).not.toHaveBeenCalled();
  });

  it('does not ask while signed out', async () => {
    state.connectionStatus = 'disconnected';
    await plays.checkForNewPlays();
    expect(serverGet).not.toHaveBeenCalled();
  });
});

it('a page further back, or of one user, says nothing about new plays', async () => {
  answer(5, 100);
  await plays.fetchPlaysPage(0, 20);
  answer(5, 50);
  await plays.fetchPlaysPage(20, 20);
  answer(2, 70);
  await plays.fetchPlaysPage(0, 20, '7');
  expect(told).not.toHaveBeenCalled();
});
