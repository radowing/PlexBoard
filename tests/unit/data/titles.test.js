import { describe, expect, it } from 'vitest';
import {
  estimateSec,
  lengthKeyOf,
  posterKeyOf,
  typicalLengths,
} from '../../../src/js/data/titles.js';

const movie = (title) => ({ type: 'movie', title });
const episode = (grandparentTitle) => ({ type: 'episode', title: 'Pilot', grandparentTitle });

describe('names', () => {
  it('go by the show, the film and the artist or album', () => {
    expect(lengthKeyOf(episode('Show'))).toBe('episode|Show');
    expect(lengthKeyOf({ type: 'show', title: 'Show' })).toBe('episode|Show');
    const track = { type: 'track', title: 'Song', parentTitle: 'LP', grandparentTitle: 'Band' };
    expect(lengthKeyOf(track)).toBe('track|Band');
    expect(posterKeyOf(track)).toBe('album|Band|LP');
    expect(posterKeyOf(episode('Show'))).toBe('show|Show');
    // A film and a show can have the same name.
    expect(posterKeyOf(movie('Show'))).toBe('movie|Show');
  });

  it('are empty when there is nothing to go by', () => {
    for (const item of [{}, { type: 'clip', title: 'Trailer' }, { type: 'episode', title: 'x' }]) {
      expect(lengthKeyOf(item)).toBe('');
      expect(posterKeyOf(item)).toBe('');
    }
  });
});

describe('estimates', () => {
  it('come from the show, then from all episodes, then from the usual length', () => {
    const lengths = { 1: 1200, 2: 1400, 3: 3000, 4: 3000, 5: 3000, 6: null };
    const names = Object.fromEntries(
      Object.keys(lengths).map((key) => [key, key < 3 ? 'episode|Short' : 'episode|Long']),
    );
    const typical = typicalLengths(lengths, names);
    expect(estimateSec(episode('Short'), typical)).toBe(1300);
    expect(estimateSec(episode('Another'), typical)).toBe(2320);
    expect(estimateSec(movie('Film'), typical)).toBe(6000);
    expect(estimateSec({}, typical)).toBe(1800);
  });

  it('need a few titles before they speak for a whole type', () => {
    const typical = typicalLengths({ 1: 600 }, { 1: 'movie|Short film' });
    expect(estimateSec(movie('Short film'), typical)).toBe(600);
    expect(estimateSec(movie('Another'), typical)).toBe(6000);
  });
});
