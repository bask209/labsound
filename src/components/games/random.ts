import type { Clip } from '../../lib/state/library';

export const rnd = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0] % n;

/** Fisher-Yates: every order is equally likely. */
export function shuffle<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = rnd(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Stems and the full mix of one performance count as the same piece. */
const pieceOf = (id: string) => /figaro/.test(id) ? 'figaro' : id;

/** Clips a new round may use: never the piece that was just played, unless nothing else exists. */
export function freshClips<T extends Pick<Clip, 'id'>>(clips: readonly T[], previous: string): T[] {
  const rest = clips.filter((clip) => pieceOf(clip.id) !== pieceOf(previous));
  return rest.length ? rest : [...clips];
}

/** Uniform draw from the fresh clips. */
export function drawClip<T extends Pick<Clip, 'id'>>(clips: readonly T[], previous: string): T {
  const clip = clips[rnd(clips.length)];
  const fresh = freshClips(clips, previous);
  return fresh.includes(clip) ? clip : fresh[rnd(fresh.length)];
}
