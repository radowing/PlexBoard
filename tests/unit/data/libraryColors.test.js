import { describe, expect, it } from 'vitest';
import { libraryColors } from '../../../src/js/data/libraryColors.js';

const libraries = (...types) => types.map((type, i) => ({ key: String(i + 1), type }));
const colors = (...types) => [...libraryColors(libraries(...types)).values()];

describe('libraryColors', () => {
  it('gives the first of each type the colour of its plays', () => {
    expect(colors('artist', 'show', 'movie')).toEqual([
      'var(--type-track)',
      'var(--type-episode)',
      'var(--type-movie)',
    ]);
  });

  it('gives every other library one of its own', () => {
    const six = colors('movie', 'movie', 'show', 'photo', 'artist', 'show');
    expect(new Set(six).size).toBe(6);
    expect(six[0]).toBe('var(--type-movie)');
  });

  it('runs into grey rather than start again', () => {
    const nine = colors(...Array(9).fill('movie'));
    expect(new Set(nine.slice(0, 4)).size).toBe(4);
    expect(new Set(nine.slice(4))).toEqual(new Set(['var(--type-other)']));
  });
});
