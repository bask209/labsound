/**
 * Controlled comparison of two decodes of the same master (spec 07):
 *   1. require/convert to a common rate (resample candidate once, recorded);
 *   2. estimate lag on the mid signal (normalised FFT xcorr, labsound.align.xcorr@1);
 *   3. apply the INTEGER part of the lag by trimming (no interpolation of either
 *      signal for listening); the sub-sample remainder is reported, not applied;
 *   4. measure BS.1770-5 loudness on the same overlapping interval for both;
 *   5. one constant gain per source (decideGain: match + common attenuation for
 *      ≤ −1 dBTP), no limiter; then remeasure;
 *   6. residual = gRef·ref − gCand·cand on the aligned overlap.
 * Uncertain/incompatible alignment => no residual and not eligible for formal ABX.
 */
import type { AlignmentResult, DecodedAudio, GainDecision, LoudnessReport, ProcessingRecord } from '../../contracts';
import { estimateLag } from '../alignment/xcorr';
import { measureLoudness, decideGain, refineGain } from '../loudness/bs1770';
import { planResample, resample } from '../dsp/resample';

export const PIPELINE_METHOD = 'labsound.compare@1';

export interface Comparison {
  method: string;
  sampleRate: number;
  channels: number;
  alignment: AlignmentResult;
  eligible: boolean;               // aligned with confidence (formal ABX allowed)
  integerLag: number;
  subSampleRemainder: number;
  overlap: { refStart: number; candStart: number; frames: number };
  ref: Float32Array[];             // aligned overlap, before gain
  cand: Float32Array[];
  loudness: { ref: LoudnessReport; cand: LoudnessReport };
  gain: GainDecision;
  remeasured: { ref: LoudnessReport; cand: LoudnessReport } | null;
  residual: Float32Array[] | null; // after gain
  residualExactlyZero: boolean;
  residualRmsDb: number | null;    // re full scale
  residualRelDb: number | null;    // residual RMS relative to gained reference RMS
  processing: ProcessingRecord[];
}

const mid = (ch: Float32Array[]) => {
  if (ch.length === 1) return ch[0];
  const out = new Float32Array(ch[0].length);
  for (let i = 0; i < out.length; i++) out[i] = 0.5 * (ch[0][i] + ch[1][i]);
  return out;
};
const rms = (ch: Float32Array[]) => {
  let s = 0, n = 0;
  for (const c of ch) { for (let i = 0; i < c.length; i++) s += c[i] * c[i]; n += c.length; }
  return Math.sqrt(s / Math.max(1, n));
};
const db = (x: number) => (x > 0 ? 20 * Math.log10(x) : -200);
const scaled = (ch: Float32Array[], gDb: number) => {
  const g = Math.pow(10, gDb / 20);
  return ch.map((c) => { const o = new Float32Array(c.length); for (let i = 0; i < c.length; i++) o[i] = c[i] * g; return o; });
};

export function compare(refA: DecodedAudio, candA: DecodedAudio): Comparison {
  const processing: ProcessingRecord[] = [];
  if (refA.channels !== candA.channels) throw new Error('E_UNSUPPORTED_LAYOUT');
  const sr = refA.sampleRate;
  let cand = candA.float;
  if (candA.sampleRate !== sr) {
    const liveBytes = [...refA.float, ...cand, ...(refA.int ?? []), ...(candA.int ?? [])]
      .reduce((sum, channel) => sum + channel.byteLength, 0);
    const longest = cand.reduce((length, channel) => Math.max(length, channel.length), 0);
    planResample(longest, candA.sampleRate, sr, { channels: cand.length, liveBytes });
    cand = cand.map((c) => resample(c, candA.sampleRate, sr, { quality: 'high' }));
    processing.push({ kind: 'resample', params: { from: candA.sampleRate, to: sr }, method: 'labsound.resample.kaiser@1', appliedTo: 'both', mode: 'scientific' });
  }
  const ref = refA.float;
  const alignment = estimateLag(mid(ref), mid(cand), sr, { maxLagSamples: Math.round(sr * 0.5) });
  const eligible = alignment.status === 'verified-controlled-source' || alignment.status === 'aligned-provenance-unknown';
  const k = Math.round(alignment.fineLag);
  // cand[n + k] ≈ ref[n]
  const refStart = Math.max(0, -k), candStart = Math.max(0, k);
  const frames = Math.max(0, Math.min(ref[0].length - refStart, cand[0].length - candStart));
  const r = ref.map((c) => c.subarray(refStart, refStart + frames));
  const c = cand.map((x) => x.subarray(candStart, candStart + frames));
  processing.push({ kind: 'trim', params: { lagSamples: k, refStart, candStart, frames }, method: alignment.method, appliedTo: 'both', mode: 'scientific' });
  if (alignment.polarityInverted) processing.push({ kind: 'polarity', params: { detected: true, applied: false }, method: alignment.method, appliedTo: 'analysis', mode: 'scientific' });

  const range = { start: 0, end: frames, sampleRate: sr };
  const refOptions = { range, channelMask: refA.channelMask };
  const candOptions = { range, channelMask: candA.channelMask };
  const lr = measureLoudness(r, sr, refOptions), lc = measureLoudness(c, sr, candOptions);
  const decided = decideGain({ ref: lr, cand: lc }, 'ref', { maxTruePeakDbtp: -1 });
  let gain = decided;
  let remeasured: Comparison['remeasured'] = null, residual: Float32Array[] | null = null, residualRmsDb: number | null = null, residualRelDb: number | null = null;
  let residualExactlyZero = false;
  if (decided.status !== 'refused') {
    let rg = scaled(r, decided.gainsDb.ref ?? 0), cg = scaled(c, decided.gainsDb.cand ?? 0);
    const first = { ref: measureLoudness(rg, sr, refOptions), cand: measureLoudness(cg, sr, candOptions) };
    const refined = refineGain(decided, first, (g) => ({
      ref: measureLoudness(scaled(r, g.ref ?? 0), sr, refOptions), cand: measureLoudness(scaled(c, g.cand ?? 0), sr, candOptions),
    }), { maxTruePeakDbtp: -1 });
    gain = refined.decision;
    const gr = gain.gainsDb.ref ?? 0, gc = gain.gainsDb.cand ?? 0;
    if (refined.changed) { rg = scaled(r, gr); cg = scaled(c, gc); }
    remeasured = { ref: refined.reports.ref, cand: refined.reports.cand };
    processing.push({ kind: 'gain', params: { refDb: gr, candDb: gc, commonDb: gain.commonAttenuationDb, residualLu: gain.residualMismatchLu }, method: 'labsound.bs1770-5@1', appliedTo: 'both', mode: 'scientific' });
    if (eligible && gain.status !== 'refused') {
      residual = rg.map((x, ch) => { const o = new Float32Array(frames); const y = cg[ch]; for (let i = 0; i < frames; i++) o[i] = x[i] - y[i]; return o; });
      const difference = rms(residual), reference = rms(rg);
      residualExactlyZero = difference === 0;
      if (!residualExactlyZero) {
        residualRmsDb = db(difference);
        if (reference > 0) residualRelDb = residualRmsDb - db(reference);
      }
    }
  }
  return {
    method: PIPELINE_METHOD, sampleRate: sr, channels: refA.channels, alignment, eligible, integerLag: k,
    subSampleRemainder: alignment.fineLag - k, overlap: { refStart, candStart, frames }, ref: r, cand: c,
    loudness: { ref: lr, cand: lc }, gain, remeasured, residual, residualExactlyZero, residualRmsDb, residualRelDb, processing,
  };
}

/** Plain-object export (no audio) with method metadata (spec 07: exports). */
export function comparisonReport(cmp: Comparison, meta: Record<string, unknown>) {
  const { ref, cand, residual, ...rest } = cmp;
  return { ...meta, ...rest, exportedAt: new Date().toISOString() };
}
