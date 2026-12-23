// ── TITLES ────────────────────────────────────────────────────────────────────
// What is remembered of a title for when the server no longer has it: under
// which name, and how long it probably was. Pure: no DOM, network or state.
//
// Names, not rating keys: a history row keeps its names when the title is
// deleted, and a film that is deleted and added again gets another key.

/**
 * Whose length stands for an item's own: its show, film or artist.
 * @param {object} item - A row of the history or the sessions, or metadata.
 * @returns {string} '' when there is nothing to go by.
 */
export function lengthKeyOf({ type, title, grandparentTitle }) {
  const name = type === 'episode' || type === 'track' ? grandparentTitle : title;
  // Plex gives a show the usual length of its episodes.
  const kind = type === 'show' ? 'episode' : type;
  return name && ['episode', 'movie', 'track'].includes(kind) ? `${kind}|${name}` : '';
}

/** Whose poster an item has: its show's, its album's or its own. */
export function posterKeyOf({ type, title, parentTitle, grandparentTitle }) {
  if (type === 'episode') return grandparentTitle ? `show|${grandparentTitle}` : '';
  if (type === 'track') return parentTitle ? `album|${grandparentTitle || ''}|${parentTitle}` : '';
  return type === 'movie' && title ? `movie|${title}` : '';
}

/** Fewer than this say little about all films, or all episodes. */
const ENOUGH = 5;

/** When nothing is known, in seconds. */
const USUAL_SEC = { movie: 6000, episode: 2400, track: 210 };

/** @typedef {{ byName: Map<string, number>, byType: Map<string, number> }} TypicalLengths */

/** @type {TypicalLengths} */
export const NO_LENGTHS = { byName: new Map(), byType: new Map() };

/**
 * The average lengths of what is known, per name and per type. Each title
 * counts once, however often it was played.
 * @param {Record<string, number|null>} durations - ratingKey -> seconds
 * @param {Record<string, string>} lengthKeys - ratingKey -> lengthKeyOf()
 * @returns {TypicalLengths}
 */
export function typicalLengths(durations, lengthKeys) {
  const names = new Map();
  const types = new Map();
  const add = (sums, key, sec) => {
    const sum = sums.get(key) || { sec: 0, titles: 0 };
    sums.set(key, { sec: sum.sec + sec, titles: sum.titles + 1 });
  };
  for (const [ratingKey, name] of Object.entries(lengthKeys)) {
    const sec = durations[ratingKey];
    if (!sec) continue;
    add(names, name, sec);
    add(types, name.split('|', 1)[0], sec);
  }
  const averages = (sums, atLeast) =>
    new Map(
      [...sums]
        .filter(([, { titles }]) => titles >= atLeast)
        .map(([key, { sec, titles }]) => [key, Math.round(sec / titles)]),
    );
  return { byName: averages(names, 1), byType: averages(types, ENOUGH) };
}

/**
 * How long an item of unknown length probably is, in seconds: as the rest of
 * its show or artist, else as the server's other films, episodes or tracks.
 * @param {object} item
 * @param {TypicalLengths} typical
 */
export const estimateSec = (item, { byName, byType }) =>
  byName.get(lengthKeyOf(item)) ?? byType.get(item.type) ?? USUAL_SEC[item.type] ?? 1800;
