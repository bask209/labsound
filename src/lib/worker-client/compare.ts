import { LabSoundError, type AlignmentResult, type DecodedAudio, type ProcessingRecord } from '../../contracts';
import { estimateLag } from '../alignment/xcorr';
import { guardBytes } from '../audio/pcm';
import { requireBudget } from '../memory/budget';
import { PIPELINE_METHOD, type Comparison } from '../compare/pipeline';
import { planResample, resample } from '../dsp/resample';
import { decideGain, measureLoudness, refineGain } from '../loudness/bs1770';
import type { Checkpoint } from './checkpoint';

const CHUNK_FRAMES = 2 ** 16;

async function chunks(
  length: number, checkpoint: Checkpoint, from: number, to: number,
  process: (start: number, end: number) => void,
): Promise<void> {
  for (let start = 0; start < length; start += CHUNK_FRAMES) {
    const end = Math.min(start + CHUNK_FRAMES, length);
    process(start, end);
    if (end < length) await checkpoint(from + (to - from) * (end / length));
  }
  await checkpoint(to);
}

async function mid(channels: Float32Array[], checkpoint: Checkpoint, from: number, to: number) {
  const [left, right] = channels;
  if (!right) {
    await checkpoint(to);
    return left;
  }
  const output = new Float32Array(left.length);
  await chunks(output.length, checkpoint, from, to, (start, end) => {
    for (let i = start; i < end; i++) output[i] = 0.5 * (left[i] + right[i]);
  });
  return output;
}

async function scaled(
  channels: Float32Array[], gainDb: number, checkpoint: Checkpoint, from: number, to: number,
) {
  const gain = Math.pow(10, gainDb / 20);
  const output = channels.map(channel => new Float32Array(channel.length));
  await chunks(channels[0].length, checkpoint, from, to, (start, end) => {
    for (let ch = 0; ch < channels.length; ch++) {
      const input = channels[ch];
      const out = output[ch];
      for (let i = start; i < end; i++) out[i] = input[i] * gain;
    }
  });
  return output;
}

function rmsDb(energy: number, samples: number): number {
  const rms = Math.sqrt(energy / Math.max(1, samples));
  return rms > 0 ? 20 * Math.log10(rms) : -200;
}

async function subtract(
  ref: Float32Array[], cand: Float32Array[], checkpoint: Checkpoint,
) {
  let refEnergy = 0;
  let residualEnergy = 0;
  const frames = ref[0].length;
  const residual = [];
  for (let ch = 0; ch < ref.length; ch++) {
    const x = ref[ch];
    const y = cand[ch];
    const out = new Float32Array(frames);
    residual.push(out);
    await chunks(frames, checkpoint, 0.9 + 0.09 * ch / ref.length, 0.9 + 0.09 * (ch + 1) / ref.length, (start, end) => {
      for (let i = start; i < end; i++) {
        out[i] = x[i] - y[i];
        residualEnergy += out[i] * out[i];
        refEnergy += x[i] * x[i];
      }
    });
  }
  const samples = frames * ref.length;
  const residualExactlyZero = residualEnergy === 0;
  const residualRmsDb = residualExactlyZero ? null : rmsDb(residualEnergy, samples);
  return {
    residual, residualExactlyZero, residualRmsDb,
    residualRelDb: residualRmsDb === null || refEnergy === 0 ? null : residualRmsDb - rmsDb(refEnergy, samples),
  };
}

/** Async orchestration of the same kernels and coordinates as labsound.compare@1. */
export async function compareInChunks(
  refA: DecodedAudio, candA: DecodedAudio, checkpoint: Checkpoint, workspaceBytes?: number, prealigned?: AlignmentResult,
): Promise<Comparison> {
  const ref = refA.float;
  const sr = refA.sampleRate;
  const channelCount = refA.channels;
  let cand = candA.float;
  if (channelCount < 1 || channelCount !== candA.channels || [ref, cand].some(
    planar => planar.length !== channelCount || planar.some(channel => channel.length !== planar[0].length),
  )) throw new LabSoundError('E_UNSUPPORTED_LAYOUT');

  const liveBytes = [...ref, ...cand, ...(refA.int ?? []), ...(candA.int ?? [])]
    .reduce((sum, channel) => sum + channel.byteLength, 0);
  const resampling = candA.sampleRate !== sr;
  const refLength = ref[0].length;
  const candLength = resampling
    ? planResample(cand[0].length, candA.sampleRate, sr, { channels: channelCount, liveBytes }).length
    : cand[0].length;
  const maxLag = Math.round(sr * 0.5);
  const shorter = Math.min(refLength, candLength);
  const longest = Math.max(refLength, candLength);
  const lagLimit = Math.min(maxLag, longest - Math.min(shorter, Math.max(32, Math.ceil(shorter / 2))));
  const fftSize = !prealigned && shorter >= 3 ? 2 ** Math.ceil(Math.log2(longest + lagLimit)) : 0;
  // Bound the internal FFT and planar derivatives before starting allocations.
  const estimate = liveBytes + (resampling ? candLength * channelCount * 4 : 0) +
    (!prealigned && channelCount > 1 ? (refLength + candLength) * 4 : 0) +
    Math.max(fftSize * 32 + (fftSize ? (2 * lagLimit + 1) * 8 : 0), shorter * channelCount * 12);
  guardBytes(estimate);
  if (workspaceBytes !== undefined) requireBudget(workspaceBytes + estimate);

  const processing: ProcessingRecord[] = [];
  if (resampling) {
    const output = [];
    for (let ch = 0; ch < cand.length; ch++) {
      output.push(resample(cand[ch], candA.sampleRate, sr, { quality: 'high' }));
      await checkpoint(0.2 * (ch + 1) / cand.length);
    }
    cand = output;
    processing.push({
      kind: 'resample', params: { from: candA.sampleRate, to: sr },
      method: 'labsound.resample.kaiser@1', appliedTo: 'both', mode: 'scientific',
    });
  }
  let alignment = prealigned;
  if (!alignment) {
    const refMid = await mid(ref, checkpoint, 0.2, 0.25);
    const candMid = await mid(cand, checkpoint, 0.25, 0.3);
    alignment = estimateLag(refMid, candMid, sr, { maxLagSamples: maxLag });
  }
  const eligible = alignment.status === 'verified-controlled-source' || alignment.status === 'aligned-provenance-unknown';
  const k = Math.round(alignment.fineLag);
  const refStart = Math.max(0, -k);
  const candStart = Math.max(0, k);
  const frames = Math.max(0, Math.min(refLength - refStart, candLength - candStart));
  const r = ref.map(channel => channel.subarray(refStart, refStart + frames));
  const c = cand.map(channel => channel.subarray(candStart, candStart + frames));
  processing.push({
    kind: 'trim', params: { lagSamples: k, refStart, candStart, frames },
    method: alignment.method, appliedTo: 'both', mode: 'scientific',
  });
  if (alignment.polarityInverted) {
    processing.push({
      kind: 'polarity', params: { detected: true, applied: false },
      method: alignment.method, appliedTo: 'analysis', mode: 'scientific',
    });
  }

  const range = { start: 0, end: frames, sampleRate: sr };
  const refOptions = { range, channelMask: refA.channelMask };
  const candOptions = { range, channelMask: candA.channelMask };
  await checkpoint(0.4);
  const lr = measureLoudness(r, sr, refOptions);
  await checkpoint(0.5);
  const lc = measureLoudness(c, sr, candOptions);
  await checkpoint(0.6);
  const loudness = { ref: lr, cand: lc };
  const decided = decideGain(loudness, 'ref', { maxTruePeakDbtp: -1 });
  let gain = decided;
  let remeasured: Comparison['remeasured'] = null;
  let difference: Pick<Comparison, 'residual' | 'residualExactlyZero' | 'residualRmsDb' | 'residualRelDb'> = {
    residual: null, residualExactlyZero: false, residualRmsDb: null, residualRelDb: null,
  };
  if (decided.status !== 'refused') {
    let rg = await scaled(r, decided.gainsDb.ref ?? 0, checkpoint, 0.6, 0.7);
    let cg = await scaled(c, decided.gainsDb.cand ?? 0, checkpoint, 0.7, 0.8);
    const gainedRef = measureLoudness(rg, sr, refOptions);
    await checkpoint(0.85);
    const gainedCand = measureLoudness(cg, sr, candOptions);
    await checkpoint(0.9);
    // Gating can leave a level difference after gain: verify, correct, or refuse (Astra 6.3 audit H4).
    const gainOnly = (channels: Float32Array[], db: number) => {
      const k = Math.pow(10, db / 20);
      return channels.map((x) => { const o = new Float32Array(x.length); for (let i = 0; i < x.length; i++) o[i] = x[i] * k; return o; });
    };
    const refined = refineGain(decided, { ref: gainedRef, cand: gainedCand }, (g) => ({
      ref: measureLoudness(gainOnly(r, g.ref ?? 0), sr, refOptions), cand: measureLoudness(gainOnly(c, g.cand ?? 0), sr, candOptions),
    }), { maxTruePeakDbtp: -1 });
    gain = refined.decision;
    const gr = gain.gainsDb.ref ?? 0;
    const gc = gain.gainsDb.cand ?? 0;
    processing.push({
      kind: 'gain', params: { refDb: gr, candDb: gc, commonDb: gain.commonAttenuationDb, residualLu: gain.residualMismatchLu },
      method: 'labsound.bs1770-5@1', appliedTo: 'both', mode: 'scientific',
    });
    if (refined.changed) {
      rg = await scaled(r, gr, checkpoint, 0.9, 0.92);
      cg = await scaled(c, gc, checkpoint, 0.92, 0.94);
    }
    remeasured = { ref: refined.reports.ref, cand: refined.reports.cand };
    if (eligible && gain.status !== 'refused') difference = await subtract(rg, cg, checkpoint);
  }
  return {
    method: PIPELINE_METHOD, sampleRate: sr, channels: channelCount, alignment, eligible, integerLag: k,
    subSampleRemainder: alignment.fineLag - k, overlap: { refStart, candStart, frames }, ref: r, cand: c,
    loudness, gain, remeasured, ...difference, processing,
  };
}
