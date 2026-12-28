/// <reference lib="webworker" />
import { makePicture, type Picture } from './pictures';
import { makeSound, type Part, type TrickId } from './sounds';

export interface TrickRequest { job: number; id: TrickId; part: Part; piano?: Float32Array }
export interface Prepared { left: Float32Array; right: Float32Array | null; picture: Picture | null }
export type TrickReply = { job: number; ok: Prepared } | { job: number; error: string };

self.onmessage = ({ data: { job, id, part, piano } }: MessageEvent<TrickRequest>) => {
  try {
    const sound = makeSound(id, part, piano), picture = makePicture(id, sound);
    const ok: Prepared = { left: sound.left, right: sound.right === sound.left ? null : sound.right, picture };
    self.postMessage({ job, ok } satisfies TrickReply, [ok.left.buffer, ...(ok.right ? [ok.right.buffer] : [])]);
  } catch (error) {
    self.postMessage({ job, error: String((error as Error).message) } satisfies TrickReply);
  }
};
