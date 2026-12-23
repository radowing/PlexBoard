import { describe, it, expect } from 'vitest';
import { notificationsUrl, readNotification } from '../../../src/js/plex/liveUpdates.js';

const playing = (states) =>
  JSON.stringify({
    NotificationContainer: {
      type: 'playing',
      size: states.length,
      PlaySessionStateNotification: states.map((state, i) => ({ sessionKey: String(i), state })),
    },
  });

describe('notificationsUrl', () => {
  it('uses ws for http and wss for https, with the token', () => {
    expect(notificationsUrl('http://10.0.0.2:32400', 't k')).toBe(
      'ws://10.0.0.2:32400/:/websockets/notifications?X-Plex-Token=t+k',
    );
    expect(notificationsUrl('https://1-2-3-4.abc.plex.direct:32400', 't')).toBe(
      'wss://1-2-3-4.abc.plex.direct:32400/:/websockets/notifications?X-Plex-Token=t',
    );
  });
});

describe('readNotification', () => {
  it('refreshes on playback notifications', () => {
    expect(readNotification(playing(['playing']))).toEqual({ refresh: true, stopped: false });
    expect(readNotification(playing(['paused', 'buffering']))).toEqual({
      refresh: true,
      stopped: false,
    });
  });

  it('notices a play that stopped', () => {
    expect(readNotification(playing(['playing', 'stopped']))).toEqual({
      refresh: true,
      stopped: true,
    });
  });

  it('ignores other notifications and garbage', () => {
    const activity = JSON.stringify({ NotificationContainer: { type: 'activity' } });
    expect(readNotification(activity)).toEqual({ refresh: false, stopped: false });
    expect(readNotification('not json')).toEqual({ refresh: false, stopped: false });
    expect(readNotification('{}')).toEqual({ refresh: false, stopped: false });
  });
});
