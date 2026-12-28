/** Makes sounds and pictures in one worker, ahead of the press, and keeps the most recent ones. */
import { loadManifest, loadVariant } from '../state/library';
import { FS, type Part, type TrickId } from './sounds';
import type { Prepared, TrickReply, TrickRequest } from './tricks.worker';

export type { Prepared };
/** The recording behind the backwards trick. */
export const PIANO = 'piano-bach-ishizaka';
const KEEP = 6;
const cache = new Map<string, Promise<Prepared>>();
const waiting = new Map<number, { resolve: (value: Prepared) => void; reject: (reason: Error) => void }>();
let worker: Worker | null = null;
let jobs = 0;

function open(): Worker {
  if (worker) return worker;
  const fresh = worker = new Worker(new URL('./tricks.worker.ts', import.meta.url), { type: 'module' });
  fresh.onmessage = ({ data }: MessageEvent<TrickReply>) => {
    const job = waiting.get(data.job);
    waiting.delete(data.job);
    if ('ok' in data) job?.resolve(data.ok); else job?.reject(new Error(data.error));
  };
  fresh.onerror = (event) => {
    event.preventDefault?.();
    worker = null;
    for (const job of waiting.values()) job.reject(new Error('E_WORKER'));
    waiting.clear();
  };
  return fresh;
}

async function piano(): Promise<Float32Array> {
  const clip = (await loadManifest()).clips.find((c) => c.id === PIANO), variant = clip?.variants.find((v) => v.id === 'mp3-128');
  if (!clip || !variant) throw new Error('E_INTERNAL');
  const audio = await loadVariant(clip, variant), step = audio.sampleRate / FS, right = audio.float[1] ?? audio.float[0];
  // A stretch with clear hammer strokes, in mono at the deck's rate. The piano has almost nothing near the top of the range, so straight lines will do.
  return Float32Array.from({ length: Math.round(4.6 * FS) }, (_, i) => {
    const at = (2.4 * FS + i) * step, k = Math.floor(at), f = at - k, mix = (n: number) => ((audio.float[0][n] ?? 0) + (right[n] ?? 0)) / 2;
    return mix(k) + f * (mix(k + 1) - mix(k));
  });
}

export function prepare(id: TrickId, part: Part): Promise<Prepared> {
  const key = `${id}.${part}`, known = cache.get(key);
  cache.delete(key);
  const result = known ?? (async () => {
    const source = id === 'reverse' ? await piano() : undefined;
    const job = ++jobs;
    return new Promise<Prepared>((resolve, reject) => {
      waiting.set(job, { resolve, reject });
      open().postMessage({ job, id, part, piano: source } satisfies TrickRequest, source ? [source.buffer] : []);
    });
  })();
  cache.set(key, result);
  if (!known) result.catch(() => { if (cache.get(key) === result) cache.delete(key); }); // it can be asked for again
  while (cache.size > KEEP) cache.delete(cache.keys().next().value!);
  return result;
}
