import { describe, it, expect } from 'vitest';
import { groupAdditions } from '../../../src/js/data/recentlyAdded.js';

const season = (index, addedAt, show = '9') => ({
  ratingKey: `${show}${index}`,
  type: 'season',
  title: `Season ${index}`,
  parentRatingKey: show,
  parentTitle: `Show ${show}`,
  thumb: `/season/${index}`,
  parentThumb: `/show/${show}`,
  addedAt,
});

describe('groupAdditions', () => {
  it('names movies, seasons, episodes and albums, each by its own fields', () => {
    const items = [
      { ratingKey: '1', type: 'movie', title: 'Film', year: 2020, thumb: '/film', addedAt: 9 },
      season(2, 8),
      {
        ratingKey: '3',
        type: 'episode',
        title: 'Pilot',
        grandparentRatingKey: '30',
        grandparentTitle: 'Other Show',
        grandparentThumb: '/other',
        thumb: '/still',
        parentIndex: 1,
        index: 4,
        addedAt: 7,
      },
      { ratingKey: '4', type: 'album', title: 'LP', parentTitle: 'Band', thumb: '/lp', addedAt: 6 },
    ];
    const shown = groupAdditions(items).map(({ kind, title, subtitle, poster, isSquare }) => [
      kind,
      title,
      subtitle,
      poster,
      isSquare,
    ]);
    expect(shown).toEqual([
      ['movie', 'Film', '2020', '/film', false],
      ['episode', 'Show 9', 'Season 2', '/season/2', false],
      ['episode', 'Other Show', 'S01E04 - Pilot', '/other', false],
      ['track', 'LP', 'Band', '/lp', true],
    ]);
  });

  it('makes one poster of a show added whole, where its newest season was', () => {
    const items = [
      { ratingKey: '1', type: 'movie', title: 'Old', addedAt: 1 },
      season(1, 5),
      season(3, 7),
      season(2, 6),
      { ratingKey: '2', type: 'movie', title: 'New', addedAt: 8 },
    ];
    const additions = groupAdditions(items);
    expect(additions.map((a) => a.title)).toEqual(['New', 'Show 9', 'Old']);
    expect(additions[1]).toMatchObject({ subtitle: '3 seasons', poster: '/show/9', addedAt: 7 });
  });

  it('counts the episodes of a show, and leaves other shows apart', () => {
    const episode = (index, show) => ({
      ratingKey: `${show}-${index}`,
      type: 'episode',
      title: `Episode ${index}`,
      grandparentRatingKey: show,
      grandparentTitle: `Show ${show}`,
      addedAt: 10 - index,
    });
    const additions = groupAdditions([episode(1, 'a'), episode(2, 'a'), episode(3, 'b')]);
    expect(additions.map((a) => a.subtitle)).toEqual(['2 episodes', 'Episode 3']);
  });

  it('does not need any field to be there', () => {
    expect(groupAdditions([])).toEqual([]);
    expect(groupAdditions([{ ratingKey: '1', type: 'photo' }])[0]).toMatchObject({
      kind: 'other',
      title: 'Untitled',
      subtitle: '',
      addedAt: 0,
    });
  });
});
