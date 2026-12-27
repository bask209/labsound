/**
 * Built-in sample library: manifest + lazily fetched, decoded variants.
 * Decoding happens at native rate via src/lib/audio/decode (never decodeAudioData
 * at the context rate). Results are cached per variant for the page lifetime.
 */
import type { FileAudio } from '../audio/decode';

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
const cache = new Map<string, Promise<FileAudio>>();

export function loadManifest(): Promise<Manifest> {
  manifestP ??= fetch('/audio/manifest.json').then((r) => { if (!r.ok) throw new Error('manifest'); return r.json(); })
    .catch((error) => { manifestP = null; throw error; }); // a lost connection can be retried
  return manifestP;
}

export function variantUrl(clip: Clip, v: Variant): string {
  if (v.url) return v.url;
  const ext: Record<string, string> = { flac: 'master.flac' };
  if (v.file) return `/audio/${clip.id}/${v.file}`;
  if (ext[v.id]) return `/audio/${clip.id}/${ext[v.id]}`;
  const map: Record<string, string> = { aac: 'm4a', mp3: 'mp3', opus: 'opus', vorbis: 'ogg' };
  return `/audio/${clip.id}/${v.id}.${map[v.codec] ?? v.codec}`;
}

export async function loadVariant(clip: Clip, v: Variant, signal?: AbortSignal): Promise<FileAudio> {
  const key = `${clip.id}/${v.id}`;
  signal?.throwIfAborted();
  const cached = cache.get(key);
  if (cached) {
    const audio = await cached;
    signal?.throwIfAborted();
    return audio;
  }
  const pending = (async () => {
    const res = await fetch(variantUrl(clip, v), { signal });
    if (!res.ok) throw new Error(`fetch ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const { decodeFile } = await import('../audio/decode');
    signal?.throwIfAborted();
    const audio = await decodeFile(bytes);
    signal?.throwIfAborted();
    return audio;
  })();
  if (signal) {
    // A caller can cancel its own request without invalidating another exhibit's cached audio.
    const audio = await pending;
    if (!cache.has(key)) cache.set(key, Promise.resolve(audio));
    return audio;
  }
  cache.set(key, pending);
  pending.catch(() => cache.delete(key));
  return pending;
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
