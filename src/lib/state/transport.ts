/**
 * Shared transport bus between a player and the views that display it.
 * Positions are in seconds of the SOURCE timeline (views convert to their own axes).
 */
type PosListener = (seconds: number, playing: boolean) => void;
type SeekListener = (seconds: number) => void;
const pos = new Set<PosListener>();
const seek = new Set<SeekListener>();
let last = { seconds: 0, playing: false };

export function publishPosition(seconds: number, playing: boolean) { last = { seconds, playing }; for (const l of pos) l(seconds, playing); }
export function onPosition(cb: PosListener): () => void { pos.add(cb); cb(last.seconds, last.playing); return () => pos.delete(cb); }
export function requestSeek(seconds: number) { for (const l of seek) l(seconds); }
export function onSeekRequest(cb: SeekListener): () => void { seek.add(cb); return () => seek.delete(cb); }
