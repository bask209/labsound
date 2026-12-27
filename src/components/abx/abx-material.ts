/**
 * The prepared material of one formal ABX run (audit H6). Preparation freezes a single object with the
 * audio identities, the compared range, the gain compensation and the selection it came from. Begin,
 * the stored record and any resume are all checked against this one object, never against live
 * form state. Read-only with respect to the protocol: it only compares values the protocol already holds.
 */
import { LabSoundError, type ExperimentConfig, type GainDecision, type LoudnessReport, type TimeRange } from '../../contracts';
import type { FileAudio } from '../../lib/audio/decode';
import type { Excerpt } from '../../lib/compare/excerpt';
import type { Comparison } from '../../lib/compare/pipeline';
import { MATCH_TOLERANCE_LU } from '../../lib/loudness/bs1770';
import type { AnalysisClient } from '../../lib/worker-client';
import type { ResumeMeta } from '../../lib/experiments/abx-resume';

export interface PreparedMaterial {
  readonly source: 'library' | 'files';
  readonly clipId: string;
  readonly variantId: string;
  readonly n: number;
  /**
   * SHA-256 of the two prepared inputs' bytes (personal files, or library assets verified against the manifest
   * digests). Fingerprints stay in the sealed run metadata, never in exported results.
   */
  readonly hashes: readonly [string, string];
  /** True when the two slots would play exactly the same samples after alignment and gain (Astra UX review #4). */
  readonly nullTest: boolean;
  readonly playbackRate: number;
  readonly fingerprint: string;
  readonly sourceA: string;
  readonly sourceB: string;
  readonly range: Readonly<TimeRange>;
  readonly gains: Readonly<{ ref: number; cand: number }>;
  /** Set when the test uses part of the visitor's files. */
  readonly excerpt?: Readonly<Excerpt> | null;
}

/** The two versions as the engine will play them: aligned, at the output rate, before the constant slot gain. */
export interface PlaybackPair { sampleRate: number; ref: Float32Array[]; cand: Float32Array[]; gain: GainDecision }

/**
 * Verify the same resampling and constant slot gain that the engine uses, off the main thread.
 * A gain determined at the comparison rate can be invalid at the output rate. The rendered samples are kept, so
 * the engine loads exactly the audio that was measured instead of resampling it again.
 */
export async function renderPlaybackPair(
  client: Pick<AnalysisClient, 'playbackRender'>,
  comparison: Pick<Comparison, 'sampleRate' | 'ref' | 'cand' | 'gain'>,
  playbackRate: number,
  options: { signal?: AbortSignal; onProgress?: (fraction: number) => void } = {},
): Promise<PlaybackPair> {
  const { sampleRate, ref, cand, gain } = comparison;
  if (sampleRate === playbackRate) return { sampleRate, ref, cand, gain };
  const render = (channels: Float32Array[], gainDb: number, from: number) =>
    client.playbackRender(channels, sampleRate, playbackRate, gainDb, {
      signal: options.signal, onProgress: (fraction) => options.onProgress?.(from + fraction / 2),
    });
  const a = await render(ref, gain.gainsDb.ref ?? 0, 0);
  const b = await render(cand, gain.gainsDb.cand ?? 0, 0.5);
  return { sampleRate: playbackRate, ref: a.rendered, cand: b.rendered, gain: playbackGain(gain, a.report!, b.report!) };
}

/** Accept the gain only if the two rendered versions still match in level and keep their headroom. */
export function playbackGain(gain: GainDecision, ref: LoudnessReport, cand: LoudnessReport): GainDecision {
  if (ref.integratedLufs === null || cand.integratedLufs === null) throw new LabSoundError('E_LOUDNESS_UNDEFINED');
  const residualMismatchLu = Math.abs(ref.integratedLufs - cand.integratedLufs);
  if (!(residualMismatchLu <= MATCH_TOLERANCE_LU)) throw new LabSoundError('E_LEVEL_MISMATCH');
  const peak = Math.max(ref.truePeakDbtp, cand.truePeakDbtp);
  if (!(peak <= -1)) throw new LabSoundError('E_ABX_PLAYBACK_PEAK');
  return { ...gain, residualMismatchLu, headroomDbtp: -peak };
}

/** Compare signed, energy-normalized stereo correlations on the aligned overlap. */
export function stereoChannelsSwapped(ref: Float32Array[], cand: Float32Array[]): boolean {
  if (ref.length !== 2 || cand.length !== 2) return false;
  const [left, right] = ref;
  const [candLeft, candRight] = cand;
  let refEnergy = 0, candEnergy = 0, direct = 0, swapped = 0;
  for (let i = 0; i < left.length; i++) {
    const l = left[i], r = right[i], a = candLeft[i], b = candRight[i];
    refEnergy += l * l + r * r;
    candEnergy += a * a + b * b;
    direct += l * a + r * b;
    swapped += l * b + r * a;
  }
  const norm = Math.sqrt(refEnergy * candEnergy);
  // Demand both a strong exchanged-channel match and a clear advantage over the original order.
  return norm > 0 && swapped / norm >= 0.9 && (swapped - direct) / norm >= 0.1;
}

/** Local identity of the preparation procedure and the exact overlap sent to playback. */
export async function preparationFingerprint(
  comparison: Pick<Comparison, 'method' | 'alignment' | 'overlap' | 'sampleRate' | 'ref' | 'cand'>,
  inputs: readonly Pick<FileAudio, 'descriptor' | 'sampleRate' | 'channels' | 'channelMask'>[],
  playbackRate: number,
): Promise<string> {
  const { method, alignment, overlap, sampleRate, ref, cand } = comparison;
  const procedure = JSON.stringify({
    version: 1, method, alignment: alignment.method, overlap, sampleRate, playbackRate,
    inputs: inputs.map(({ descriptor, sampleRate, channels, channelMask }) => ({
      container: descriptor.container, codec: descriptor.codec, decoder: descriptor.decoder,
      delayRemoved: descriptor.delayRemoved, sampleRate, channels, channelMask, frames: descriptor.frames,
    })),
  });
  const channelDigests: string[][] = [];
  const digest = async (bytes: Uint8Array<ArrayBuffer>) => {
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
  };
  // Hash bounded chunks so Web Crypto never needs a copy of the entire prepared pair.
  const chunkBytes = 2 ** 20;
  const scratch = new Uint8Array(chunkBytes);
  for (const channel of [...ref, ...cand]) {
    const bytes = new Uint8Array(channel.buffer, channel.byteOffset, channel.byteLength);
    const chunks: string[] = [];
    for (let start = 0; start < bytes.length; start += chunkBytes) {
      const chunk = bytes.subarray(start, start + chunkBytes);
      scratch.set(chunk);
      chunks.push(await digest(scratch.subarray(0, chunk.length)));
    }
    channelDigests.push(chunks);
  }
  return digest(new TextEncoder().encode(JSON.stringify([procedure, channelDigests])));
}

/** Source identifiers exactly as Begin records them in the run's config. */
export function sourcesFor(source: 'library' | 'files', clipId: string, variantId: string) {
  return source === 'files'
    ? { sourceA: 'user-file-A', sourceB: 'user-file-B' }
    : { sourceA: `${clipId}/flac`, sourceB: `${clipId}/${variantId}` };
}

export function freezeMaterial(m: Omit<PreparedMaterial, 'sourceA' | 'sourceB'>): PreparedMaterial {
  return Object.freeze({
    ...m, ...sourcesFor(m.source, m.clipId, m.variantId),
    hashes: Object.freeze([m.hashes[0], m.hashes[1]]) as readonly [string, string],
    range: Object.freeze({ ...m.range }), gains: Object.freeze({ ...m.gains }),
  });
}

/**
 * Exact equality of the prepared playback material: the aligned PCM of both slots, each multiplied by the
 * constant playback gain the engine applies. This is what the listener actually hears, so it decides whether a run
 * is a null test, independently of source ids, containers, metadata or file hashes (Astra UX review #4).
 */
export function identicalPlayback(ref: readonly Float32Array[], cand: readonly Float32Array[], gainRefDb: number, gainCandDb: number): boolean {
  if (ref.length !== cand.length) return false;
  const ga = 10 ** (gainRefDb / 20), gb = 10 ** (gainCandDb / 20);
  for (let c = 0; c < ref.length; c++) {
    const a = ref[c], b = cand[c];
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (Math.fround(ga * a[i]) !== Math.fround(gb * b[i])) return false;
  }
  return true;
}

export function renderedIdentity(pair: PlaybackPair): Pick<PreparedMaterial, 'gains' | 'nullTest'> {
  const gains = { ref: pair.gain.gainsDb.ref ?? 0, cand: pair.gain.gainsDb.cand ?? 0 };
  return { gains, nullTest: identicalPlayback(pair.ref, pair.cand, gains.ref, gains.cand) };
}

/** Resume requires the same procedure, aligned PCM, input identities, range and gains. */
export function matchesRun(p: PreparedMaterial, config: ExperimentConfig, meta: ResumeMeta): boolean {
  if (!meta.preparationFingerprint || meta.preparationFingerprint !== p.fingerprint) return false;
  if (meta.source !== p.source || meta.n !== config.trials) return false;
  if (p.source === 'library' && (meta.clipId !== p.clipId || meta.variantId !== p.variantId)) return false;
  if (p.source === 'files' && !(meta.fileHashes && meta.fileHashes[0] === p.hashes[0] && meta.fileHashes[1] === p.hashes[1])) return false;
  if (p.source === 'library' && meta.libraryHashes && !(meta.libraryHashes[0] === p.hashes[0] && meta.libraryHashes[1] === p.hashes[1])) return false;
  if (meta.nullTest !== undefined && meta.nullTest !== p.nullTest) return false;
  if (meta.excerpt?.startSeconds !== p.excerpt?.startSeconds || meta.excerpt?.seconds !== p.excerpt?.seconds) return false;
  if (config.sourceA !== p.sourceA || config.sourceB !== p.sourceB) return false;
  const r = config.range;
  if (r.start !== p.range.start || r.end !== p.range.end || r.sampleRate !== p.range.sampleRate) return false;
  const g = config.gainDecision?.gainsDb ?? {};
  return (g.ref ?? 0) === p.gains.ref && (g.cand ?? 0) === p.gains.cand;
}

/**
 * A null run plays identical material in both slots (audit N5). The flag measured at preparation decides, from the
 * result record or else the sealed run metadata. Records from before the flag existed fall back to identical source
 * ids or identical file hashes.
 */
export function isNullRun(
  result: { config: Pick<ExperimentConfig, 'sourceA' | 'sourceB'>; nullTest?: unknown },
  meta?: Pick<ResumeMeta, 'nullTest' | 'fileHashes'> | null,
): boolean {
  if (typeof result.nullTest === 'boolean') return result.nullTest;
  if (typeof meta?.nullTest === 'boolean') return meta.nullTest;
  if (result.config.sourceA === result.config.sourceB) return true;
  const h = meta?.fileHashes;
  return !!h && h[0] === h[1];
}
