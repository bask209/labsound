/**
 * Built-in sample library: manifest + lazily fetched, decoded variants.
 * Decoding happens at native rate via src/lib/audio/decode (never decodeAudioData
 * at the context rate). FLAC decodes in a worker, which can hand over the first seconds
 * while the rest of the same file downloads. The last few decoded variants are cached.
 */
import type { DetailedAudio, FileAudio } from '../audio/decode';
import type { PcmPrefix } from '../audio/flac';
import type { FromFlacWorker, ToFlacWorker } from '../audio/flac.worker';

export interface Variant {
  id: string; encoder: string; encoderVersion: string; encoderArgs: string[];
  bitrateMode: string; effectiveFileBitrateBps: number; byteLength: number; sha256: string;
  codec: string; sampleRate: number; channels: number; bitsPerSample: number | null;
  streamBitrateBps: number | null; decodedDelayFrames: number | null; decodedPaddingFrames: number | null;
  integratedLufs: number; samplePeakDbfs: number; truePeakDbtp: number; file?: string; url?: string;
}
export interface Clip {
  id: string; author: string; license: string; licenseUrl: string; sourceUrl: string;
  concept: { en: string; es: string };
  source: { sampleRate: number; bitsPerSample: number; channels: number; frames: number; integratedLufs: number; truePeakDbtp: number; sha256: string; pcmSha256: string };
  variants: Variant[];
  /** synthetic (generated) | acoustic | historical | electronic | field; absent on the original synthetic clips. */
  kind?: string;
  /** Real clips require an explicit true to serve as lossless references. */
  referenceGrade?: boolean;
  stereoScoring?: boolean;
  native?: { sampleRate: number; bitsPerSample: number; channels: number; format: string };
  title?: string; attribution?: string; sourcePage?: string; caveats?: string | null;
  credit?: {
    text: { en: string; es: string };
    sourceUrl: string;
    licenseUrl: { en: string; es: string };
    licenseLabel: string;
  };
}
/** Clips fit to be the lossless reference of a comparison (test signals allowed). */
export function asReference(c: Clip): boolean {
  return !c.kind || c.kind === 'synthetic' ? c.referenceGrade !== false : c.referenceGrade === true;
}
/** Clips fit for codec/quality listening: real music or musical synthetic, with a trustworthy lossless master. */
export const forListening = (c: Clip) => c.id !== 'sweep-tones' && asReference(c);
/** Scored width, swap and fold-down rounds need meaningful L/R differences. */
export const forStereoScoring = (c: Clip) =>
  forListening(c) && c.stereoScoring !== false && (c.native?.channels ?? c.source.channels) === 2;
/** Beyond CD needs original capture resolution rather than the playback master's format. */
export const forBeyondCd = (c: Clip) =>
  asReference(c) && !!c.native && (c.native.sampleRate > 48000 || c.native.bitsPerSample > 16);
export interface Manifest { version: number; ffmpeg: string; clips: Clip[] }

let manifestP: Promise<Manifest> | null = null;

export function loadManifest(): Promise<Manifest> {
  manifestP ??= fetch('/audio/manifest.json').then((r) => { if (!r.ok) throw new Error('manifest'); return r.json(); })
    .catch((error) => { manifestP = null; throw error; }); // a lost connection can be retried
  return manifestP;
}

export function variantUrl(clip: Clip, v: Variant): string {
  const extensions: Record<string, string> = { aac: 'm4a', mp3: 'mp3', opus: 'opus', vorbis: 'ogg' };
  const file = v.file ?? (v.id === 'flac' ? 'master.flac' : `${v.id}.${extensions[v.codec] ?? v.codec}`);
  const url = v.url || `/audio/${clip.id}/${file}`;
  if (!v.sha256) return url;
  const hash = url.indexOf('#');
  const path = hash < 0 ? url : url.slice(0, hash);
  const fragment = hash < 0 ? '' : url.slice(hash);
  const separator = path.endsWith('?') || path.endsWith('&') ? '' : path.includes('?') ? '&' : '?';
  return `${path}${separator}v=${encodeURIComponent(v.sha256)}${fragment}`;
}

export type { DetailedAudio, FileAudio, PcmPrefix };
export interface LoadOptions {
  /** Hand over at least this much of a FLAC through onPrefix, if it can be decoded before the whole file. */
  prefixSeconds?: number;
  onPrefix?: (prefix: PcmPrefix) => void;
  onProgress?: (receivedBytes: number, totalBytes: number) => void;
}

/** Decoded variants kept in memory besides the ones in use. */
const CACHE_LIMIT = 3;
interface CacheEntry { audio: FileAudio; users: Set<AbortSignal> }
/** Least recently used first. */
const cache = new Map<string, CacheEntry>();

function evict() {
  const newest = [...cache.keys()].pop();
  for (const [key, entry] of cache) {
    if (cache.size <= CACHE_LIMIT) return;
    if (!entry.users.size && key !== newest) cache.delete(key);
  }
}

/** A caller's signal stands for its use of the audio: the entry is not evicted until that signal aborts. */
function use(key: string, entry: CacheEntry, signal?: AbortSignal): FileAudio {
  cache.delete(key);
  cache.set(key, entry);
  if (signal && !signal.aborted && !entry.users.has(signal)) {
    entry.users.add(signal);
    signal.addEventListener('abort', () => { entry.users.delete(signal); evict(); }, { once: true });
  }
  evict();
  return entry.audio;
}

/** One download and decode, shared by everyone waiting for the same variant. */
interface Job {
  subscribers: Set<LoadOptions>;
  abort: AbortController;
  prefix?: { seconds: number; pcm: PcmPrefix };
  received: number;
  want?: (seconds: number) => void;
  result: Promise<FileAudio>;
}
const jobs = new Map<string, Job>();

function progress(job: Job, received: number, total: number) {
  job.received = received;
  for (const { onProgress } of [...job.subscribers]) onProgress?.(received, Math.max(received, total));
}

/** A download that delivers nothing for this long has lost its connection, even if the browser keeps waiting. */
const STALL_MS = 20_000;

/** When bytes last arrived for any download: on a slow line one file can starve another without the connection being lost. */
let lastBytes = 0;

/** Fetch a file in chunks. Anything that goes wrong on the way is a connection problem, never a decoding one. */
async function download(url: string, signal: AbortSignal, onChunk: (bytes: Uint8Array) => void): Promise<void> {
  const request = new AbortController();
  const cancel = () => request.abort(signal.reason);
  signal.addEventListener('abort', cancel, { once: true });
  if (signal.aborted) cancel();
  const arrives = async <T>(part: Promise<T>): Promise<T> => {
    const began = performance.now();
    let timer: ReturnType<typeof setTimeout>;
    const watch = (wait: number) => {
      timer = setTimeout(() => {
        const quiet = performance.now() - Math.max(began, lastBytes);
        if (quiet >= STALL_MS) request.abort(); else watch(STALL_MS - quiet);
      }, wait);
    };
    watch(STALL_MS);
    try { const arrived = await part; lastBytes = performance.now(); return arrived; }
    catch { throw signal.aborted ? signal.reason : Object.assign(new Error('download'), { code: 'E_CONNECTION' }); }
    finally { clearTimeout(timer!); }
  };
  try {
    const res = await arrives(fetch(url, { signal: request.signal }).then((r) => { if (!r.ok) throw new Error(`fetch ${r.status}`); return r; }));
    const reader = res.body?.getReader();
    if (!reader) { onChunk(new Uint8Array(await arrives(res.arrayBuffer()))); return; }
    for (;;) {
      const { done, value } = await arrives(reader.read());
      if (done) return;
      onChunk(value);
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    request.abort();
  }
}

async function decodeHere(job: Job, url: string, detail: boolean): Promise<FileAudio> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  await download(url, job.abort.signal, (chunk) => { chunks.push(chunk); size += chunk.length; });
  const bytes = new Uint8Array(size);
  size = 0;
  for (const chunk of chunks) { bytes.set(chunk, size); size += chunk.length; }
  progress(job, size, size);
  const { decodeFile, decodeLibraryFlac } = await import('../audio/decode');
  job.abort.signal.throwIfAborted();
  return bytes[0] === 0x66 /* fLaC */ ? decodeLibraryFlac(bytes, detail) : decodeFile(bytes);
}

/** Null when the worker cannot run, or the file is not a FLAC, so the caller can decode here instead. */
async function decodeInWorker(job: Job, url: string, byteLength: number, detail: boolean): Promise<FileAudio | null> {
  let worker: Worker;
  try {
    worker = new Worker(new URL('../audio/flac.worker.ts', import.meta.url), { type: 'module' });
  } catch { return null; }
  const { signal } = job.abort;
  const send = (message: ToFlacWorker, buffers: Transferable[] = []) => worker.postMessage(message, buffers);
  const transfer = new AbortController();
  try {
    return await new Promise<FileAudio | null>((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
      worker.onerror = (event) => { event.preventDefault?.(); resolve(null); };
      worker.onmessageerror = () => resolve(null);
      worker.onmessage = ({ data }: MessageEvent<FromFlacWorker>) => {
        if (data.type === 'full') resolve(data.audio);
        else if (data.type === 'other') resolve(null);
        else if (data.type === 'error') reject(Object.assign(new Error(data.code), { code: data.code }));
        else {
          const seconds = data.pcm.frames / data.pcm.sampleRate;
          job.prefix = { seconds, pcm: data.pcm };
          for (const subscriber of [...job.subscribers]) handOver(job, subscriber);
        }
      };
      send({ type: 'init', byteLength, detail });
      job.want = (seconds) => send({ type: 'want', seconds });
      for (const { prefixSeconds } of job.subscribers) if (prefixSeconds) job.want(prefixSeconds);
      (async () => {
        let received = 0;
        await download(url, transfer.signal, (value) => {
          received += value.length;
          const bytes = value.length === value.buffer.byteLength ? value : value.slice();
          send({ type: 'chunk', bytes }, [bytes.buffer as ArrayBuffer]);
          progress(job, received, byteLength);
        });
        send({ type: 'end' });
      })().catch(reject);
    });
  } finally {
    job.want = undefined;
    transfer.abort();
    worker.terminate();
  }
}

/** Give a subscriber the prefix once it is long enough for what it asked. */
function handOver(job: Job, subscriber: LoadOptions) {
  const { prefixSeconds, onPrefix } = subscriber;
  if (!prefixSeconds || !onPrefix || !job.prefix || job.prefix.seconds < prefixSeconds) return;
  subscriber.onPrefix = undefined;
  onPrefix(job.prefix.pcm);
}

function startJob(key: string, clip: Clip, v: Variant, detail: boolean): Job {
  const url = variantUrl(clip, v);
  const job: Job = { subscribers: new Set(), abort: new AbortController(), received: 0, result: undefined! };
  jobs.set(key, job);
  job.result = (async () => {
    await null; // Let the first caller subscribe.
    try {
      const flac = v.codec === 'flac' || v.id === 'flac';
      return (flac && typeof Worker === 'function' && await decodeInWorker(job, url, v.byteLength, detail))
        || await decodeHere(job, url, detail);
    } finally {
      if (jobs.get(key) === job) jobs.delete(key);
    }
  })();
  job.result.catch(() => {});
  return job;
}

async function subscribe(key: string, clip: Clip, v: Variant, signal: AbortSignal | undefined, options: LoadOptions, detail: boolean): Promise<FileAudio> {
  const job = jobs.get(key) ?? startJob(key, clip, v, detail);
  const subscriber = { ...options };
  job.subscribers.add(subscriber);
  if (job.received) subscriber.onProgress?.(job.received, Math.max(job.received, v.byteLength));
  let leave = () => {};
  const left = new Promise<never>((_, reject) => { leave = () => reject(signal!.reason); });
  signal?.addEventListener('abort', leave, { once: true });
  try {
    if (subscriber.prefixSeconds) {
      if (job.prefix && job.prefix.seconds >= subscriber.prefixSeconds) queueMicrotask(() => { if (!signal?.aborted) handOver(job, subscriber); });
      else job.want?.(subscriber.prefixSeconds);
    }
    return await Promise.race([job.result, left]);
  } finally {
    signal?.removeEventListener('abort', leave);
    job.subscribers.delete(subscriber);
    if (!job.subscribers.size && jobs.get(key) === job) {
      jobs.delete(key);
      job.abort.abort(new DOMException('No one is waiting for this file', 'AbortError'));
    }
  }
}

/**
 * Fetch and decode one variant. Abort `signal` when the audio is no longer needed: a download stops
 * with its last subscriber, and decoded audio stays cached at least as long as someone uses it.
 */
export async function loadVariant(clip: Clip, v: Variant, signal?: AbortSignal, options: LoadOptions = {}): Promise<FileAudio> {
  const key = `${clip.id}/${v.id}`;
  signal?.throwIfAborted();
  const cached = cache.get(key);
  if (cached) return use(key, cached, signal);
  const audio = await subscribe(key, clip, v, signal, options, false);
  return use(key, cache.get(key) ?? { audio, users: new Set() }, signal);
}

/** A FLAC with its exact integers and per-frame encoder decisions. Not cached: only one room reads them. */
export async function loadDetailed(clip: Clip, v: Variant, signal?: AbortSignal, options: LoadOptions = {}): Promise<DetailedAudio> {
  signal?.throwIfAborted();
  return await subscribe(`${clip.id}/${v.id}#detail`, clip, v, signal, options, true) as DetailedAudio;
}

/** Only the first seconds of a FLAC; the rest of the download is dropped unless someone else wants it. */
export async function loadPrefix(clip: Clip, v: Variant, seconds: number, signal?: AbortSignal): Promise<PcmPrefix> {
  signal?.throwIfAborted();
  const own = new AbortController();
  const cancel = () => own.abort(signal!.reason);
  signal?.addEventListener('abort', cancel, { once: true });
  try {
    return await new Promise<PcmPrefix>((resolve, reject) => {
      loadVariant(clip, v, own.signal, { prefixSeconds: seconds, onPrefix: resolve }).then((audio) => {
        const frames = Math.min(audio.frames, Math.ceil(seconds * audio.sampleRate));
        resolve({
          partial: true, sampleRate: audio.sampleRate, channels: audio.channels, bitsPerSample: audio.bitsPerSample!,
          frames, totalFrames: audio.frames, float: audio.float.map((channel) => channel.subarray(0, frames)),
        });
      }, reject);
    });
  } finally {
    signal?.removeEventListener('abort', cancel);
    own.abort();
  }
}

/** Mid signal (L+R)/2 or a single channel, as Float32 for analysis display. */
export function analysisChannel(a: { float: Float32Array[] }, which: 'mid' | 'left' | 'right'): Float32Array {
  const L = a.float[0], R = a.float[1] ?? a.float[0];
  if (which === 'left') return L;
  if (which === 'right') return R;
  const out = new Float32Array(L.length);
  for (let i = 0; i < L.length; i++) out[i] = 0.5 * (L[i] + R[i]);
  return out;
}
