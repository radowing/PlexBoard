import { describe, it, expect } from 'vitest';
import {
  NO_FILTERS,
  filterPlays,
  groupByDay,
  isFiltered,
  needsLocalPlays,
  playTitles,
} from '../../../src/js/data/historyFilters.js';

// Tests run with TZ=America/New_York (see vitest.config.js).
const NOW = new Date(2026, 2, 10, 12, 0, 0); // 10 March 2026, noon local
const at = (...args) => Math.floor(new Date(...args).getTime() / 1000);

const PLAYS = [
  { id: 1, type: 'movie', title: 'Amélie', accountID: 1, viewedAt: at(2026, 2, 10, 9) },
  {
    id: 2,
    type: 'episode',
    grandparentTitle: 'Night Shift',
    parentTitle: 'Season 2',
    title: 'The Long Way',
    accountID: 2,
    viewedAt: at(2026, 2, 9, 23, 30),
  },
  {
    id: 3,
    type: 'track',
    grandparentTitle: 'Οδυσσέας',
    title: 'Ήλιος',
    accountID: 0,
    viewedAt: at(2026, 1, 1),
  },
  { id: 4, type: 'movie', title: 'Night Bus', accountID: 2, viewedAt: at(2025, 11, 31) },
];
const find = (filters) =>
  filterPlays(PLAYS, { ...NO_FILTERS, ...filters }, NOW).map((row) => row.id);

describe('filterPlays', () => {
  it('leaves everything without filters', () => {
    expect(find({})).toEqual([1, 2, 3, 4]);
  });

  it('finds every word, in any of the titles', () => {
    expect(find({ search: 'night' })).toEqual([2, 4]);
    expect(find({ search: '  WAY night ' })).toEqual([2]);
    expect(find({ search: 'night orchard' })).toEqual([]);
  });

  it('ignores accents, in Greek too', () => {
    expect(find({ search: 'amelie' })).toEqual([1]);
    expect(find({ search: 'ηλιος' })).toEqual([3]);
    expect(find({ search: 'ΟΔΥΣΣΕΑΣ' })).toEqual([3]);
  });

  it('narrows down by type, period and user', () => {
    expect(find({ type: 'movie' })).toEqual([1, 4]);
    expect(find({ range: 'week' })).toEqual([1, 2]);
    expect(find({ user: '2', type: 'movie' })).toEqual([4]);
  });

  it('counts account 0 as the owner', () => {
    expect(find({ user: '1' })).toEqual([1, 3]);
  });
});

describe('which filters are on', () => {
  it('a user alone is left to the server', () => {
    expect(isFiltered(NO_FILTERS)).toBe(false);
    expect(isFiltered({ ...NO_FILTERS, user: '2' })).toBe(true);
    expect(needsLocalPlays({ ...NO_FILTERS, user: '2' })).toBe(false);
    expect(needsLocalPlays({ ...NO_FILTERS, search: 'x' })).toBe(true);
  });

  it('spaces are not a search', () => {
    expect(isFiltered({ ...NO_FILTERS, search: '  ' })).toBe(false);
  });
});

describe('groupByDay', () => {
  it('groups by local day and names the last two', () => {
    const days = groupByDay(PLAYS, NOW);
    expect(days.map((day) => day.key)).toEqual([
      '2026-03-10',
      '2026-03-09', // 23:30 in New York is the 10th in UTC
      '2026-02-01',
      '2025-12-31',
    ]);
    expect(days[0].label).toBe('Today');
    expect(days[1].label).toBe('Yesterday');
    expect(days[2].label).not.toContain('2026');
    expect(days[3].label).toContain('2025');
  });

  it('keeps the plays of a day together, in order', () => {
    const rows = [at(2026, 2, 10, 11), at(2026, 2, 10, 8), 0].map((viewedAt) => ({ viewedAt }));
    const days = groupByDay(rows, NOW);
    expect(days.map((day) => day.rows.length)).toEqual([2, 1]);
    expect(days[1].label).toBe('Unknown date');
  });
});

describe('playTitles', () => {
  it('names each kind of play', () => {
    expect(
      playTitles({
        type: 'episode',
        grandparentTitle: 'Show',
        title: 'Pilot',
        parentIndex: 1,
        index: 2,
      }),
    ).toEqual({ title: 'Show', subtitle: 'S01E02 - Pilot' });
    expect(
      playTitles({ type: 'track', title: 'Song', grandparentTitle: 'Band', parentTitle: 'Album' }),
    ).toEqual({ title: 'Song', subtitle: 'Band - Album' });
    expect(playTitles({ type: 'movie', title: 'Film' }, 1999)).toEqual({
      title: 'Film',
      subtitle: 'Movie · 1999',
    });
  });

  it('leaves out what is missing', () => {
    expect(playTitles({ type: 'episode', title: 'Special' }).subtitle).toBe('Special');
    expect(playTitles({ type: 'track', title: 'Song', grandparentTitle: 'Band' }).subtitle).toBe(
      'Band',
    );
    expect(playTitles({ type: 'movie' })).toEqual({ title: 'Movie', subtitle: 'Movie' });
  });
});
