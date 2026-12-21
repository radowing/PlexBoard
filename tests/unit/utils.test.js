import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  escapeHtml,
  localDateKey,
  formatResolution,
  formatRelativeTime,
  formatDuration,
  formatStatsDuration,
  normalizePlatform,
} from '../../src/js/utils.js';

describe('escapeHtml', () => {
  it('escapes the five HTML special characters', () => {
    expect(escapeHtml(`<img src=x onerror="alert('1')">&`)).toBe(
      '&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;&amp;',
    );
  });

  it('returns an empty string for null and undefined', () => {
    expect(escapeHtml(null)).toBe('');
    expect(escapeHtml(undefined)).toBe('');
  });

  it('stringifies other values', () => {
    expect(escapeHtml(0)).toBe('0');
    expect(escapeHtml(42)).toBe('42');
    expect(escapeHtml(false)).toBe('false');
  });

  it('does not double-escape on its own, but is safe to apply twice', () => {
    expect(escapeHtml('&amp;')).toBe('&amp;amp;');
  });
});

describe('localDateKey', () => {
  it('uses the local calendar day, not UTC', () => {
    // 23:30 on 5 March in New York is already 6 March in UTC.
    const lateEvening = new Date(2026, 2, 5, 23, 30);
    expect(lateEvening.toISOString().slice(0, 10)).toBe('2026-03-06');
    expect(localDateKey(lateEvening)).toBe('2026-03-05');
  });

  it('pads month and day', () => {
    expect(localDateKey(new Date(2026, 0, 9, 12))).toBe('2026-01-09');
  });
});

describe('formatResolution', () => {
  it.each([
    ['4k', '4K'],
    ['sd', 'SD'],
    ['1080', '1080p'],
    ['720p', '720p'],
    [480, '480p'],
    [' 1080P ', '1080p'],
    ['', ''],
    [null, ''],
    [undefined, ''],
  ])('%j -> %j', (input, expected) => {
    expect(formatResolution(input)).toBe(expected);
  });
});

describe('formatRelativeTime', () => {
  afterEach(() => vi.useRealTimers());

  it('describes recent times relative to now', () => {
    vi.useFakeTimers();
    const now = new Date(2026, 5, 15, 12, 0, 0);
    vi.setSystemTime(now);
    const sec = Math.floor(now.getTime() / 1000);

    expect(formatRelativeTime(sec - 10)).toBe('Just now');
    expect(formatRelativeTime(sec - 5 * 60)).toBe('5m ago');
    expect(formatRelativeTime(sec - 3 * 3600)).toBe('3h ago');
    expect(formatRelativeTime(sec - 30 * 3600)).toBe('Yesterday');
    expect(formatRelativeTime(sec - 10 * 86400)).toMatch(/2026/);
  });

  it('shows a dash for a missing time', () => {
    expect(formatRelativeTime(0)).toBe('-');
    expect(formatRelativeTime(undefined)).toBe('-');
  });
});

describe('formatDuration', () => {
  it('formats seconds', () => {
    expect(formatDuration(8, 'sec')).toBe('8s');
    expect(formatDuration(45 * 60, 'sec')).toBe('45m');
    expect(formatDuration(83 * 60, 'sec')).toBe('1h 23m');
  });

  it('formats milliseconds', () => {
    expect(formatDuration(90 * 60 * 1000, 'ms')).toBe('1h 30m');
    expect(formatDuration(999, 'ms')).toBe('0s');
  });

  it('auto-detects milliseconds above 100000', () => {
    expect(formatDuration(5_400_000)).toBe('1h 30m');
    expect(formatDuration(5400)).toBe('1h 30m');
  });

  it('returns 0s for nothing', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(undefined)).toBe('0s');
  });
});

describe('formatStatsDuration', () => {
  it.each([
    [0, '0m'],
    [-5, '0m'],
    [59, '0m'],
    [25 * 60, '25m'],
    [3 * 3600 + 7 * 60, '3h 7m'],
    [2 * 86400 + 5 * 3600 + 59 * 60, '2d 5h'],
  ])('%i s -> %s', (input, expected) => {
    expect(formatStatsDuration(input)).toBe(expected);
  });
});

describe('normalizePlatform', () => {
  it.each([
    ['android', 'Android'],
    ['iOS', 'iOS'],
    ['osx', 'macOS'],
    ['Mac OS X', 'macOS'],
    ['tizen', 'Samsung TV'],
    ['webOS', 'LG TV'],
    ['Unknown Platform', 'Unknown'],
    ['  roku  ', 'Roku'],
  ])('maps %j to %j', (input, expected) => {
    expect(normalizePlatform(input)).toBe(expected);
  });

  it('capitalises platforms it does not know', () => {
    expect(normalizePlatform('nintendo')).toBe('Nintendo');
  });

  it('returns Unknown for an empty platform', () => {
    expect(normalizePlatform('')).toBe('Unknown');
    expect(normalizePlatform(undefined)).toBe('Unknown');
  });

  it('names known clients built on a cross-platform framework', () => {
    expect(normalizePlatform('Flutter', 'Plezy')).toBe('Plezy');
    expect(normalizePlatform('flutter', '', 'My Plexamp')).toBe('Plexamp');
  });

  it('falls back to the product, then the framework, for unknown framework clients', () => {
    expect(normalizePlatform('Electron', 'Some Player')).toBe('Some Player');
    expect(normalizePlatform('Electron')).toBe('Electron');
  });
});
