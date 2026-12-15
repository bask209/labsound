import type { AlignmentResult, DecodedAudio } from '../../contracts/index.ts';
import { resample } from '../dsp/resample.ts';
import { spectrumReader } from '../ml/spectrum.ts';
import { estimateLag } from './xcorr.ts';

export const RECORDING_ALIGNMENT = 'labsound.align.recording@2';
const RATE = 8000;
const HOP = RATE / 50;
const FFT = 512;
const BANDS = [80, 160, 320, 640, 1100, 1700, 2500, 3400, 3900];
const TAPS = [-18, -12, -6, 0, 6, 12, 18];
const SEARCH = .055;
const LOCAL_SECONDS = .36;

export interface AlignmentSegment {
  referenceSeconds: number;
  candidateSeconds: number;
  lagSeconds: number;
  correlation: number;
  uncertaintySeconds: number;
  levelDifferenceDb: number;
  spectralDifferenceDb: number;
  agrees: boolean;
}

export interface RecordingAlignment {
  method: typeof RECORDING_ALIGNMENT;
  alignment: AlignmentResult;
  condition: 'stable' | 'edited' | 'drift' | 'ambiguous' | 'insufficient' | 'incompatible';
  segments: AlignmentSegment[];
  candidates: { lagSeconds: number; support: number; correlation: number }[];
  agreement: number;
  driftUncertaintyPpm: number | null;
  differentMaster: boolean | null;
  layout: 'mono' | 'stereo-mid' | 'mixed-mid' | 'unsupported';
}

type Point = Omit<AlignmentSegment, 'agrees'>;

export type AlignmentSource = Pick<DecodedAudio, 'sourceId' | 'sampleRate' | 'channels' | 'frames'>;
export interface AlignmentRead { source: 0 | 1; start: number; end: number }
type Batches<T> = Generator<AlignmentRead | null, T, Float32Array>;

export function readAlignmentPcm(audio: DecodedAudio, start: number, end: number): Float32Array {
  const [left, right] = audio.float;
  if (!right) return left.slice(start, end);
  return Float32Array.from({ length: end - start }, (_, i) => (left[start + i] + right[start + i]) * .5);
}

export function alignmentScratchBytes(ref: AlignmentSource, cand: AlignmentSource): number {
  // Downsampled mono, band fingerprints, and a single bounded native PCM/FFT request.
  return Math.ceil((ref.frames / ref.sampleRate + cand.frames / cand.sampleRate) * 34500) + 20 * 2 ** 20;
}

function supported(audio: AlignmentSource) {
  return Number.isSafeInteger(audio.sampleRate) && audio.sampleRate >= RATE && audio.sampleRate <= 384000 &&
    (audio.channels === 1 || audio.channels === 2) && audio.frames >= 3;
}

/** Fractional box integration, chunked at the caller. PCM scratch scales at 8 kHz. */
function* reduced(audio: AlignmentSource, source: 0 | 1): Batches<Float32Array> {
  const ratio = audio.sampleRate / RATE;
  const output = new Float32Array(Math.floor(audio.frames / ratio));
  for (let start = 0; start < output.length; start += RATE * 4) {
    const end = Math.min(output.length, start + RATE * 4);
    const first = Math.floor(start * ratio);
    const pcm = yield { source, start: first, end: Math.min(audio.frames, Math.ceil(end * ratio)) };
    for (let i = start; i < end; i++) {
      const lo = i * ratio, hi = (i + 1) * ratio;
      let sum = 0;
      for (let at = Math.floor(lo); at < hi && at < audio.frames; at++) {
        sum += pcm[at - first] * (Math.min(hi, at + 1) - Math.max(lo, at));
      }
      output[i] = sum / ratio;
    }
    yield null;
  }
  return output;
}

function* fingerprint(signal: Float32Array): Batches<{ bands: Float32Array; active: Uint8Array }> {
  const frames = Math.max(0, 1 + Math.floor((signal.length - FFT) / HOP));
  const bands = new Float32Array(frames * (BANDS.length - 1));
  const active = new Uint8Array(frames);
  const read = spectrumReader(FFT);
  const width = BANDS.length - 1;
  const edges = BANDS.map(hz => Math.ceil(hz * FFT / RATE));
  for (let i = 0; i < frames; i++) {
    const { power } = read(signal, i * HOP);
    let total = 0;
    for (let b = 0; b < width; b++) {
      let energy = 0;
      for (let k = edges[b]; k < edges[b + 1]; k++) energy += power[k];
      bands[i * width + b] = 10 * Math.log10(energy + 1e-8);
      total += energy;
    }
    active[i] = Number(total > .001);
    if (i % 256 === 255) yield null;
  }
  return { bands, active };
}

type Fingerprint = ReturnType<typeof fingerprint> extends Batches<infer T> ? T : never;

function anchors({ active }: Fingerprint) {
  const margin = TAPS[TAPS.length - 1];
  const count = Math.min(32, Math.ceil(active.length / 44));
  const selected = [];
  for (let n = 0; n < count; n++) {
    const lo = Math.max(margin, Math.floor(n * active.length / count));
    const hi = Math.min(active.length - margin, Math.floor((n + 1) * active.length / count));
    const center = (lo + hi) / 2;
    let best = -Infinity, bestIndex = lo;
    for (let i = lo; i < hi; i++) {
      if (!active[i]) continue;
      let support = 0;
      for (const tap of TAPS) support += active[i + tap];
      const score = support - Math.abs(i - center) / (hi - lo);
      if (support >= 4 && score > best) {
        best = score;
        bestIndex = i;
      }
    }
    if (best > -Infinity) selected.push(bestIndex);
  }
  return selected;
}

function proposals(source: Fingerprint, target: Fingerprint, anchor: number) {
  const width = BANDS.length - 1;
  const template = new Float32Array(width * TAPS.length);
  const delta = new Float32Array(width);
  const available = TAPS.filter(tap => source.active[anchor + tap]);
  for (let t = 0; t < available.length; t++) {
    for (let b = 0; b < width; b++) template[t * width + b] = source.bands[(anchor + available[t]) * width + b];
  }
  const scores = new Float32Array(target.active.length).fill(Infinity);
  const margin = TAPS[TAPS.length - 1];
  for (let i = margin; i < scores.length - margin; i++) {
    if (!target.active[i]) continue;
    delta.fill(0);
    let sum = 0, energy = 0, missed = 0;
    for (let t = 0; t < available.length; t++) {
      const frame = i + available[t];
      if (!target.active[frame]) missed++;
      for (let b = 0; b < width; b++) {
        const diff = template[t * width + b] - target.bands[frame * width + b];
        delta[b] += diff;
        sum += diff;
        energy += diff * diff;
      }
    }
    const size = available.length * width;
    let eq = 0;
    for (const band of delta) eq += band * band;
    const transient = energy - eq / available.length;
    const shape = (eq - sum * sum / width) / available.length;
    scores[i] = (transient + .3 * shape) / size + 30 * missed;
  }
  const best = [];
  for (let n = 0; n < 5; n++) {
    let index = -1, value = Infinity;
    for (let i = margin; i < scores.length - margin; i++) {
      if (scores[i] < value) {
        value = scores[i];
        index = i;
      }
    }
    if (index < 0) break;
    best.push(index);
    scores.fill(Infinity, Math.max(0, index - 30), index + 31);
  }
  return best;
}

function point(ref: Float32Array, cand: Float32Array, rate: number, rt: number, ct: number, search: number): Point | null {
  const length = Math.round(LOCAL_SECONDS * rate);
  const lo = Math.round(rt * rate - length / 2), right = Math.round(ct * rate - length / 2);
  if (lo < 0 || right < 0 || lo + length > ref.length || right + length > cand.length) return null;
  const a = ref.subarray(lo, lo + length), b = cand.subarray(right, right + length);
  const match = estimateLag(a, b, rate, { maxLagSamples: Math.round(search * rate) });
  if (match.status !== 'aligned-provenance-unknown' && Math.abs(match.peakCorrelation) < .94) return null;
  if (match.reasonCodes.includes('align.reason.searchBoundary') || match.reasonCodes.includes('align.reason.periodic')) return null;
  const shift = Math.round(match.fineLag);
  let a2 = 0, b2 = 0, ad = 0, bd = 0;
  for (let i = Math.max(1, 1 - shift); i < Math.min(a.length, b.length - shift); i++) {
    a2 += a[i] ** 2;
    b2 += b[i + shift] ** 2;
    ad += (a[i] - a[i - 1]) ** 2;
    bd += (b[i + shift] - b[i + shift - 1]) ** 2;
  }
  const lagSeconds = (right - lo + match.fineLag) / rate;
  const levelDifferenceDb = 10 * Math.log10((b2 + 1e-14) / (a2 + 1e-14));
  return {
    referenceSeconds: rt, candidateSeconds: rt + lagSeconds, lagSeconds,
    correlation: match.peakCorrelation, uncertaintySeconds: match.lagUncertainty / rate,
    levelDifferenceDb, spectralDifferenceDb: 10 * Math.log10((bd + 1e-14) / (ad + 1e-14)) - levelDifferenceDb,
  };
}

function* windowAt(audio: AlignmentSource, source: 0 | 1, center: number, rate: number): Batches<{ start: number; pcm: Float32Array }> {
  const start = Math.max(0, Math.round((center - .25) * audio.sampleRate));
  const end = Math.min(audio.frames, Math.round((center + .25) * audio.sampleRate));
  const pcm = yield { source, start, end };
  return {
    start: start / audio.sampleRate,
    pcm: audio.sampleRate === rate ? pcm : resample(pcm, audio.sampleRate, rate, { quality: 'high' }),
  };
}

function* refine(ref: AlignmentSource, cand: AlignmentSource, match: Point): Batches<Point> {
  const { referenceSeconds: rt, candidateSeconds: ct } = match;
  const rate = ref.sampleRate;
  const a = yield* windowAt(ref, 0, rt, rate);
  const b = yield* windowAt(cand, 1, ct, rate);
  const precise = point(a.pcm, b.pcm, rate, rt - a.start, ct - b.start, .0025);
  if (!precise) return match;
  const lagSeconds = precise.lagSeconds + b.start - a.start;
  return { ...precise, referenceSeconds: rt, candidateSeconds: rt + lagSeconds, lagSeconds };
}

function median(values: number[]) {
  const sorted = values.slice().sort((a, b) => a - b);
  const i = (sorted.length - 1) / 2;
  return (sorted[Math.floor(i)] + sorted[Math.ceil(i)]) / 2;
}

function clusters(points: Point[]) {
  const groups: Point[][] = [];
  for (const point of points.slice().sort((a, b) => a.lagSeconds - b.lagSeconds)) {
    const last = groups.at(-1);
    if (!last || point.lagSeconds - last[0].lagSeconds > .025) groups.push([point]);
    else last.push(point);
  }
  return groups.map(group => {
    // One vote per roughly independent reference segment, including reverse matches.
    const distinct: Point[] = [];
    for (const best of group.slice().sort((a, b) => Math.abs(b.correlation) - Math.abs(a.correlation))) {
      if (distinct.every(other => Math.abs(best.referenceSeconds - other.referenceSeconds) > .27)) distinct.push(best);
    }
    return distinct.sort((a, b) => a.referenceSeconds - b.referenceSeconds);
  }).sort((a, b) => b.length - a.length ||
    median(b.map(p => Math.abs(p.correlation))) - median(a.map(p => Math.abs(p.correlation))));
}

function line(points: Point[]) {
  const slopes: number[] = [];
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
    const distance = points[j].referenceSeconds - points[i].referenceSeconds;
    if (distance >= 1) slopes.push((points[j].lagSeconds - points[i].lagSeconds) / distance);
  }
  const slope = slopes.length ? median(slopes) : 0;
  const intercept = median(points.map(p => p.lagSeconds - slope * p.referenceSeconds));
  const span = points.at(-1)!.referenceSeconds - points[0].referenceSeconds;
  const errors = points.map(p => Math.abs(p.lagSeconds - intercept - slope * p.referenceSeconds));
  const noise = median(errors);
  const uncertainty = span > 0 ? Math.max(noise, .000015) * 3 / span : Infinity;
  const fit = points.length >= 4 && span >= 3 && Math.abs(slope * span) >= .00018 &&
    Math.abs(slope) > 3 * uncertainty && errors.filter(error => error < Math.max(.00015, 3 * noise)).length >= .8 * points.length;
  return { slope, intercept, fit, uncertainty };
}

export function* alignmentBatches(ref: AlignmentSource, cand: AlignmentSource): Batches<RecordingAlignment> {
  const sr = ref.sampleRate;
  const result: RecordingAlignment = {
    method: RECORDING_ALIGNMENT,
    alignment: {
      method: RECORDING_ALIGNMENT, referenceId: ref.sourceId, candidateId: cand.sourceId, sampleRate: sr,
      coarseLag: 0, fineLag: 0, lagUncertainty: 0, driftPpm: null,
      overlap: { start: 0, end: 0, sampleRate: sr }, peakCorrelation: 0, polarityInverted: false,
      channelsSwapped: false, confidence: 0, status: 'uncertain', reasonCodes: [], transformations: [],
    },
    condition: 'insufficient', segments: [], candidates: [], agreement: 0,
    driftUncertaintyPpm: null, differentMaster: null, layout: 'unsupported',
  };
  if (!supported(ref) || !supported(cand)) return result;
  result.layout = ref.channels !== cand.channels ? 'mixed-mid' : ref.channels === 1 ? 'mono' : 'stereo-mid';
  const a = yield* reduced(ref, 0);
  const b = yield* reduced(cand, 1);
  const fa = yield* fingerprint(a);
  const fb = yield* fingerprint(b);
  const points: Point[] = [];
  for (const reverse of [false, true]) {
    const source = reverse ? fb : fa, target = reverse ? fa : fb;
    for (const anchor of anchors(source)) {
      const time = (anchor * HOP + FFT / 2) / RATE;
      for (const candidate of proposals(source, target, anchor)) {
        const other = (candidate * HOP + FFT / 2) / RATE;
        const found = point(a, b, RATE, reverse ? other : time, reverse ? time : other, SEARCH);
        if (found) points.push(found);
      }
      yield null;
    }
  }
  // Very short excerpts have too few fingerprint frames for independent anchors.
  if (Math.max(a.length, b.length) <= RATE * 1.65) {
    const reference = yield { source: 0, start: 0, end: ref.frames };
    const candidate = yield { source: 1, start: 0, end: cand.frames };
    const adapted = sr === cand.sampleRate ? candidate : resample(candidate, cand.sampleRate, sr);
    const alignment = estimateLag(reference, adapted, sr, { maxLagSamples: Math.round(sr * .5) });
    if (alignment.status === 'aligned-provenance-unknown') {
      const lagSeconds = alignment.fineLag / sr;
      const referenceSeconds = (alignment.overlap.start + alignment.overlap.end) / (2 * sr);
      const measurement = point(reference, adapted, sr, referenceSeconds, referenceSeconds + lagSeconds, .0025);
      if (measurement) result.segments = [{ ...measurement, agrees: true }];
      result.candidates = [{ lagSeconds, support: 1, correlation: Math.abs(alignment.peakCorrelation) }];
      result.agreement = 1;
      result.condition = 'stable';
    } else {
      result.condition = alignment.reasonCodes.includes('align.reason.periodic') ? 'ambiguous' :
        alignment.status === 'incompatible' ? 'incompatible' : 'insufficient';
    }
    result.alignment = { ...alignment, method: RECORDING_ALIGNMENT, referenceId: ref.sourceId, candidateId: cand.sourceId };
    return result;
  }

  const groups = clusters(points);
  const best = groups[0];
  if (!best) {
    if (fa.active.some(Boolean) && fb.active.some(Boolean)) {
      result.condition = 'incompatible';
      result.alignment.status = 'incompatible';
      result.alignment.reasonCodes.push('align.reason.lowCorrelation');
    }
    return result;
  }
  const precise: Point[][] = [];
  for (const group of groups.slice(0, 8)) {
    const local: Point[] = [];
    for (const p of group) local.push(yield* refine(ref, cand, p));
    precise.push(local);
  }
  const primary = precise[0];
  const model = line(primary);
  const lag = median(primary.map(p => p.lagSeconds));
  const peak = median(primary.map(p => p.correlation));
  const alternatives = precise.slice(1);
  const competing = alternatives.find(group => group.length >= Math.max(2, .35 * primary.length));
  const edit = competing && (
    competing.at(-1)!.referenceSeconds < primary[0].referenceSeconds ||
    primary.at(-1)!.referenceSeconds < competing[0].referenceSeconds
  );
  const ordered = primary.map(p => p.lagSeconds).sort((x, y) => x - y);
  const spread = ordered[Math.floor(.85 * (ordered.length - 1))] - ordered[Math.floor(.15 * (ordered.length - 1))];
  const fits = (p: Point) => Math.abs(p.lagSeconds - (model.fit ? model.intercept + model.slope * p.referenceSeconds : lag)) <= .00025;
  result.segments = precise.flatMap((group, index) => group.map(p => ({ ...p, agrees: index === 0 && fits(p) })))
    .sort((x, y) => x.referenceSeconds - y.referenceSeconds);
  // The largest group can hold nearby but different offsets (it clusters within 25 ms), so its members must also fit
  // the model to count; a run of misfits at either end of the recording is an edit (Astra 6.3 audit N1). Weaker
  // alternative peaks in other groups (repetitive music) are judged by `competing`, not here.
  const timeline = primary.slice().sort((x, y) => x.referenceSeconds - y.referenceSeconds).map(fits);
  const primaryFit = timeline.filter(Boolean).length / Math.max(1, timeline.length);
  const misfitRun = (list: boolean[]) => { let n = 0; for (const ok of list) { if (ok) break; n++; } return n; };
  const endEdit = timeline.length >= 4 && Math.max(misfitRun(timeline), misfitRun(timeline.slice().reverse())) >= 2;
  const stable = primary.length >= 2 && spread <= .00025 && primaryFit >= .9;
  result.condition = edit ? 'edited' : competing ? 'ambiguous' : endEdit ? 'edited' : model.fit ? 'drift' : stable ? 'stable' : 'insufficient';
  result.agreement = result.segments.filter(segment => segment.agrees).length / Math.max(1, result.segments.length);
  result.candidates = precise.map(group => ({
    lagSeconds: median(group.map(p => p.lagSeconds)), support: group.length,
    correlation: median(group.map(p => Math.abs(p.correlation))),
  }));
  result.differentMaster = result.condition === 'stable' ?
    Math.abs(median(primary.map(p => p.levelDifferenceDb))) >= 1 ||
      Math.abs(median(primary.map(p => p.spectralDifferenceDb))) >= 1.2 : null;
  const fineLag = (model.fit ? model.intercept : lag) * sr;
  const eligible = result.condition === 'stable';
  const overlapStart = Math.max(0, Math.ceil(-fineLag));
  result.alignment = {
    ...result.alignment,
    coarseLag: Math.round(median(best.map(p => p.lagSeconds)) * sr), fineLag,
    lagUncertainty: sr * Math.max(median(primary.map(p => p.uncertaintySeconds)), spread / 2),
    driftPpm: model.fit ? model.slope * 1e6 : null,
    overlap: eligible ? { start: overlapStart, end: Math.min(ref.frames, Math.ceil(cand.frames * sr / cand.sampleRate - fineLag)), sampleRate: sr } : result.alignment.overlap,
    peakCorrelation: peak, polarityInverted: peak < 0, confidence: result.agreement * Math.abs(peak),
    status: eligible ? 'aligned-provenance-unknown' : 'uncertain',
    reasonCodes: eligible ? [] : [result.condition === 'ambiguous' ? 'align.reason.periodic' :
      result.condition === 'drift' ? 'align.reason.drift' : result.condition === 'edited' ? 'align.reason.edited' : 'align.reason.insufficientOverlap'],
  };
  result.driftUncertaintyPpm = model.fit ? model.uncertainty * 1e6 : null;
  return result;
}

export function alignRecording(ref: DecodedAudio, cand: DecodedAudio): RecordingAlignment {
  const batches = alignmentBatches(ref, cand);
  let progress = batches.next();
  while (!progress.done) {
    const read = progress.value;
    progress = batches.next(read ? readAlignmentPcm(read.source === 0 ? ref : cand, read.start, read.end) : new Float32Array());
  }
  return progress.value;
}
