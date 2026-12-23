import { describe, expect, it } from 'vitest';
import { NO_FILTERS } from '../../src/js/data/historyFilters.js';
import { formatRoute, parseRoute } from '../../src/js/routes.js';

describe('routes', () => {
  it('give the same address back', () => {
    for (const hash of [
      '',
      '#sessions',
      '#history',
      '#history?user=2&type=movie&range=week&search=salt+%26+%CE%B1%CE%BB%CE%AC%CF%84%CE%B9',
      '#stats',
      '#stats?range=year',
      '#user/2',
      '#user/2?range=all',
    ]) {
      expect(formatRoute(parseRoute(hash))).toBe(hash);
    }
  });

  it('read what they stand for', () => {
    expect(parseRoute('#user/12?range=week')).toEqual({ tab: 'stats', user: '12', range: 'week' });
    expect(parseRoute('#stats')).toEqual({ tab: 'stats', user: '', range: undefined });
    expect(parseRoute('#history?type=track').filters).toEqual({ ...NO_FILTERS, type: 'track' });
  });

  it('ignore what makes no sense', () => {
    for (const hash of ['#', '#nowhere', '#user/', '#user/<b>', '#toString', '#overview?x=1']) {
      expect(parseRoute(hash)).toEqual({ tab: 'overview' });
    }
    expect(parseRoute('#stats?range=toString').range).toBeUndefined();
    expect(parseRoute('#history?user=x&type=clip&range=decade&page=2').filters).toEqual(NO_FILTERS);
  });
});
