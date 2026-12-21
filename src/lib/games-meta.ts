/** Shared identity of the quick games: the hub card and the game's own page use the same colour and glyph. */
export const GAMES = [
  // Minutes are rough, first-play estimates, ordered from quickest to longest.
  { id: 'challenge.daily', key: 'daily', min: 1, color: 'lilac', glyph: '24 h' },
  { id: 'challenge.spot', key: 'spot', min: 1, color: 'pink', glyph: '1 · 2' },
  { id: 'challenge.pitch', key: 'pitch', min: 1, color: 'sky', glyph: 'Hz' },
  { id: 'challenge.codec', key: 'codec', min: 2, color: 'mint', glyph: 'MP3?' },
  { id: 'challenge.memory', key: 'memory', min: 2, color: 'tangerine', glyph: '♪♪♪' },
  { id: 'challenge.volume', key: 'volume', min: 3, color: 'pink', glyph: '±1 dB' },
  { id: 'challenge.stereo', key: 'stereo', min: 3, color: 'sky', glyph: 'L⇄R' },
  { id: 'challenge.beyondcd', key: 'beyondcd', min: 3, color: 'mint', glyph: '16/44' },
  { id: 'challenge.detective', key: 'detective', min: 4, color: 'lilac', glyph: 'kHz?' },
] as const;
export type GameMeta = typeof GAMES[number];
