/** Plain-language readings of measurements the Lab already makes. Pure: no claims beyond the numbers. */
import type { Codec, Container } from '../../contracts';
import type { FileAudio } from '../../lib/audio/decode';
import type { Comparison } from '../../lib/compare/pipeline';
import type { RecordingAlignment } from '../../lib/alignment/recording';

export type Fmt = (value: number, digits: number) => string;
export interface Verdict { key: string; params?: Record<string, string | number> }

export const STREAMING_LUFS = -14;

export function loudnessVerdict(lufs: number | null, fmt: Fmt): Verdict {
  if (lufs === null || !Number.isFinite(lufs)) return { key: 'loudNone' };
  const delta = lufs - STREAMING_LUFS;
  if (Math.abs(delta) < 0.5) return { key: 'loudNear' };
  return { key: delta < 0 ? 'loudQuieter' : 'loudLouder', params: { db: fmt(Math.abs(delta), 0) } };
}

/**
 * Whether the waveform has several short runs stuck at its own maximum magnitude, the signature of hard clipping.
 * Needs 3+ identical-extreme samples in a row, at least four times, so one limited peak never counts.
 */
export function hasFlatTops(float: Float32Array[]): boolean {
  let peak = 0;
  for (const channel of float) for (let i = 0; i < channel.length; i++) { const v = Math.abs(channel[i]); if (v > peak) peak = v; }
  if (peak < 0.05) return false;
  let runs = 0;
  for (const channel of float) {
    let run = 0;
    for (let i = 0; i < channel.length; i++) {
      if (Math.abs(channel[i]) === peak) { if (++run === 3) runs++; } else run = 0;
    }
  }
  return runs >= 4;
}

export function peakVerdict(truePeakDbtp: number, flat: boolean, fmt: Fmt): Verdict {
  if (flat) return { key: 'peakFlat' };
  if (truePeakDbtp > 0) return { key: 'peakOver', params: { db: fmt(truePeakDbtp, 1) } };
  return { key: 'peakOk' };
}

/** `edgeHz` is the band edge of the average spectrum; 0 means no measurable band. */
export function rangeVerdict(edgeHz: number, sampleRate: number, fmt: Fmt): Verdict {
  if (!(edgeHz > 0)) return { key: 'rangeNone' };
  const khz = fmt(edgeHz / 1000, 1);
  return edgeHz >= 20000 || edgeHz >= 0.85 * sampleRate / 2 ? { key: 'rangeFull', params: { khz } } : { key: 'rangeCut', params: { khz } };
}

const LOSSLESS: Codec[] = ['pcm_int', 'pcm_float', 'flac', 'alac', 'wavpack', 'dsd'];
const NAMES: Partial<Record<Codec, string>> = { flac: 'FLAC', alac: 'ALAC', wavpack: 'WavPack', dsd: 'DSD', mp3: 'MP3', aac: 'AAC', opus: 'Opus', vorbis: 'Vorbis' };

/** The container fact on its own: how the file is stored, never where the sound came from. */
export function storageVerdict(codec: Codec, container: Container): Verdict | null {
  if (codec === 'unknown') return null;
  const name = NAMES[codec] ?? (container === 'unknown' ? 'PCM' : container.toUpperCase());
  return { key: LOSSLESS.includes(codec) ? 'storedLossless' : 'storedLossy', params: { name } };
}

export function channelsVerdict(channels: number, width: number | null): Verdict {
  if (channels <= 1) return { key: 'chMono' };
  if (channels === 2) return width !== null && width < 0.005 ? { key: 'chIdentical' } : { key: 'chStereo' };
  return { key: 'chMany', params: { n: channels } };
}

export interface PairMeasure {
  loudnessRefLufs: number | null; loudnessCandLufs: number | null;
  residualRelDb: number | null; identical: boolean; bitIdentical: boolean;
}
/**
 * The PCM hash covers the integer samples at their own bit depth, whatever file holds them, so a WAV and the FLAC
 * made from it are bit-identical. A channel layout that only one file states is no difference.
 * The gain used for playback says nothing about the files: loud ones are lowered together to leave headroom.
 */
export function originalSamplesIdentical(ref: FileAudio, cand: FileAudio, comparison: Comparison, excerpt: boolean): boolean {
  const a = ref.descriptor, b = cand.descriptor;
  const { overlap, alignment } = comparison;
  return !excerpt && !ref.excerpt && !cand.excerpt && !a.delayRemoved && !b.delayRemoved &&
    a.bitsPerSample === b.bitsPerSample && (ref.channelMask ?? cand.channelMask) === (cand.channelMask ?? ref.channelMask) && ref.sampleRate === cand.sampleRate &&
    ref.sampleRate === a.sampleRate && cand.sampleRate === b.sampleRate &&
    ref.channels === cand.channels && ref.frames === cand.frames && ref.frames === a.frames && cand.frames === b.frames &&
    overlap.refStart === 0 && overlap.candStart === 0 && overlap.frames === ref.frames &&
    !alignment.polarityInverted &&
    !!a.pcmSha256 && a.pcmSha256 === b.pcmSha256;
}
export interface PairVerdict { parts: Verdict[]; notes: Verdict[] }
type MatchLike = Pick<RecordingAlignment, 'condition' | 'candidates'> & {
  alignment: Pick<RecordingAlignment['alignment'], 'fineLag' | 'sampleRate' | 'polarityInverted'>;
};

/** Headline for two files, from the alignment and residual measurements. Level and delay are the second file's, relative to the first. */
export function compareVerdict(match: MatchLike, measure: PairMeasure | null, fmt: Fmt): PairVerdict {
  const relative: Verdict = { key: 'pairRelative' };
  const delay = (seconds: number): Verdict[] => Math.abs(seconds) < 0.0005 ? []
    : [{ key: seconds > 0 ? 'pairLater' : 'pairEarlier', params: { s: fmt(Math.abs(seconds), Math.abs(seconds) >= 1 ? 2 : 3) } }];
  if (match.condition === 'stable') {
    const lag = delay(match.alignment.fineLag / match.alignment.sampleRate);
    if (!measure) return { parts: [{ key: 'pairAligned' }, ...lag], notes: lag.length ? [relative] : [] };
    const { loudnessRefLufs: ref, loudnessCandLufs: cand, residualRelDb: r } = measure;
    const level = ref !== null && cand !== null ? cand - ref : 0;
    if (measure.bitIdentical) return { parts: [{ key: 'pairBitIdentical' }], notes: [] };
    const head = measure.identical ? 'pairPlaybackIdentical' : r !== null && r <= -50 ? 'pairSame' : r !== null && r <= -12 ? 'pairNear' : 'pairDifferent';
    const levelPart = Math.abs(level) < 0.05 ? [] : [{ key: level < 0 ? 'pairQuieter' : 'pairLouder', params: { db: fmt(Math.abs(level), 1) } }];
    return { notes: levelPart.length || lag.length ? [relative] : [], parts: [
      { key: head },
      ...(match.alignment.polarityInverted ? [{ key: 'pairInvertedMod' }] : []),
      ...levelPart,
      ...lag,
    ] };
  }
  if (match.condition === 'ambiguous') {
    const [top, second] = match.candidates;
    if (top && top.correlation >= 0.8 && (!second || top.support > second.support)) {
      const lag = delay(top.lagSeconds);
      return { parts: [{ key: 'pairGuess' }, ...lag], notes: [{ key: 'pairGuessNote' }, ...(lag.length ? [relative] : [])] };
    }
    return { parts: [{ key: 'pairAmbiguous' }], notes: [] };
  }
  if (match.condition === 'drift') return { parts: [{ key: 'pairDrift' }], notes: [] };
  if (match.condition === 'edited') return { parts: [{ key: 'pairEdited' }], notes: [] };
  return { parts: [{ key: 'pairNoMatch' }], notes: [] };
}
