// ── LIBRARY COLOURS ───────────────────────────────────────────────────────────
// A colour for each library, as a CSS value. Pure: no DOM, network or state.

/** The colour each type of library shares with its plays in Stats. */
const TYPE_COLORS = {
  show: 'var(--type-episode)',
  movie: 'var(--type-movie)',
  artist: 'var(--type-track)',
};

/** For a second library of the same type, and for other types. */
const MORE_COLORS = ['var(--library-4)', 'var(--library-5)', 'var(--library-6)'];

/** Beyond those: grey, rather than a colour that already means another one. */
const NO_COLOR = 'var(--type-other)';

/**
 * No two libraries share a colour, as far as the colours go. They follow the
 * order of the server, not the sizes, so a library keeps its own as it grows.
 * @param {{ key: string, type: string }[]} libraries - As Plex lists them.
 * @returns {Map<string, string>} By library key.
 */
export function libraryColors(libraries) {
  const more = [...MORE_COLORS];
  const taken = new Set();
  return new Map(
    libraries.map(({ key, type }) => {
      const own = TYPE_COLORS[type];
      if (!own || taken.has(type)) return [key, more.shift() ?? NO_COLOR];
      taken.add(type);
      return [key, own];
    }),
  );
}
