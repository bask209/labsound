import type { DecodedAudio } from '../../contracts/index.ts';
import { fftComplex, fftReal } from '../dsp/fft.ts';
import { spectrumReader } from './spectrum.ts';

export const MATCH_RATE = 8000;
export const MATCH_SECONDS = 4;
const maxLag = MATCH_RATE / 2;
const frameSize = 512;
const frameCount = 24;
const epsilon = 1e-20;

export const matchingFeatureNames = [
  'peak', 'peakRatio', 'segmentAgreement', 'segmentCorrelation', 'melDistance', 'chromaSimilarity',
  'landmarkOverlap', 'coherenceLow', 'coherenceMid', 'coherenceHigh',
  'meanLevelDifferenceDb', 'levelDifferenceSdDb',
];

export interface MatchingCandidate {
  lagSeconds: number;
  features: number[];
}

export interface MatchingFeatures {
  candidates: MatchingCandidate[];
  silent: boolean;
  ambiguous: boolean;
}

/** Fractional box average, using the same area convention at both native rates. */
export function matchingSignal(audio: DecodedAudio): Float32Array | null {
  if (![44100, 48000].includes(audio.sampleRate) || ![1, 2].includes(audio.channels)) return null;
  const required = audio.sampleRate * MATCH_SECONDS;
  if (audio.frames < required || audio.float.length !== audio.channels
    || audio.float.some((channel) => channel.length < required)) return null;
  const [left, right] = audio.float;
  const sample = (i: number) => right ? Math.fround((left[i] + right[i]) / 2) : left[i];
  const out = new Float32Array(MATCH_RATE * MATCH_SECONDS);
  for (let i = 0; i < out.length; i++) {
    const start = i * audio.sampleRate / MATCH_RATE;
    const end = (i + 1) * audio.sampleRate / MATCH_RATE;
    let area = 0;
    for (let j = Math.floor(start); j < end; j++) {
      area += sample(j) * (Math.min(end, j + 1) - Math.max(start, j));
    }
    if (!Number.isFinite(area)) return null;
    out[i] = area / (end - start);
  }
  return out;
}

function moments(x: Float32Array) {
  const sums = new Float64Array(x.length + 1);
  const squares = new Float64Array(x.length + 1);
  for (let i = 0; i < x.length; i++) {
    sums[i + 1] = sums[i] + x[i];
    squares[i + 1] = squares[i] + x[i] ** 2;
  }
  return { sums, squares };
}

/** Overlap-normalised absolute Pearson correlation, for coarse feature proposals. */
function correlation(a: Float32Array, b: Float32Array) {
  const n = a.length;
  const size = 2 ** Math.ceil(Math.log2(n + maxLag));
  const x = new Float64Array(size);
  const y = new Float64Array(size);
  x.set(a);
  y.set(b);
  const ref = fftReal(x);
  const cand = fftReal(y);
  for (let k = 0; k < size; k++) {
    x[k] = ref.re[k] * cand.re[k] + ref.im[k] * cand.im[k];
    y[k] = ref.re[k] * cand.im[k] - ref.im[k] * cand.re[k];
  }
  fftComplex(x, y, true);
  const aa = moments(a);
  const bb = moments(b);
  const scores = new Float64Array(2 * maxLag + 1);
  for (let lag = -maxLag; lag <= maxLag; lag++) {
    const start = Math.max(0, -lag);
    const end = Math.min(n, n - lag);
    const count = end - start;
    const aSum = aa.sums[end] - aa.sums[start];
    const bSum = bb.sums[end + lag] - bb.sums[start + lag];
    const va = aa.squares[end] - aa.squares[start] - aSum ** 2 / count;
    const vb = bb.squares[end + lag] - bb.squares[start + lag] - bSum ** 2 / count;
    if (Math.min(va, vb) <= count * 1e-16) continue;
    const dot = x[(lag + size) % size] - aSum * bSum / count;
    scores[lag + maxLag] = Math.min(1, Math.abs(dot) / Math.sqrt(va * vb));
  }
  return scores;
}

function spectralBands() {
  const mel = (hz: number) => Math.log1p(hz / 700);
  const melMaximum = mel(MATCH_RATE / 2);
  return Array.from({ length: frameSize / 2 + 1 }, (_, k) => {
    const hz = k * MATCH_RATE / frameSize;
    return {
      melWeights: Array.from({ length: 16 }, (_, band) =>
        Math.max(0, 1 - Math.abs(mel(hz) * 17 / melMaximum - band - 1))),
      pitch: hz >= 55 ? (Math.round(69 + 12 * Math.log2(hz / 440)) + 120) % 12 : -1,
      band: hz < 400 ? 0 : hz < 1500 ? 1 : 2,
    };
  });
}
const bands = spectralBands();

function landmarks(power: Float64Array) {
  const peaks = [];
  for (let k = 3; k < power.length - 1; k++) {
    if (power[k] > power[k - 1] && power[k] >= power[k + 1]) peaks.push(k);
  }
  peaks.sort((a, b) => power[b] - power[a] || a - b);
  if (peaks.length < 2 || power[peaks[1]] < epsilon) return -1;
  return Math.floor(peaks[0] / 3) * 128 + Math.floor(peaks[1] / 3);
}

function normalize(values: Float64Array) {
  const total = values.reduce((sum, value) => sum + value, epsilon);
  return values.map((value) => value / total);
}

function spectralComparison(a: Float32Array, b: Float32Array, lag: number) {
  const aFrame = spectrumReader(frameSize);
  const bFrame = spectrumReader(frameSize);
  const aMel = new Float64Array(16);
  const bMel = new Float64Array(16);
  const aChroma = new Float64Array(12);
  const bChroma = new Float64Array(12);
  const aPower = new Float64Array(bands.length);
  const bPower = new Float64Array(bands.length);
  const crossReal = new Float64Array(bands.length);
  const crossImag = new Float64Array(bands.length);
  let shared = 0;
  let union = 0;
  const start = Math.max(0, -lag);
  const available = a.length - Math.abs(lag) - frameSize;
  for (let i = 0; i < frameCount; i++) {
    const at = start + Math.floor(i * available / (frameCount - 1));
    const x = aFrame(a, at);
    const y = bFrame(b, at + lag);
    const xHash = landmarks(x.power);
    const yHash = landmarks(y.power);
    if (xHash !== -1 || yHash !== -1) union++;
    if (xHash !== -1 && xHash === yHash) shared++;
    for (let k = 1; k < bands.length; k++) {
      const { melWeights, pitch } = bands[k];
      aPower[k] += x.power[k];
      bPower[k] += y.power[k];
      crossReal[k] += x.re[k] * y.re[k] + x.im[k] * y.im[k];
      crossImag[k] += x.im[k] * y.re[k] - x.re[k] * y.im[k];
      for (let m = 0; m < aMel.length; m++) {
        aMel[m] += melWeights[m] * x.power[k];
        bMel[m] += melWeights[m] * y.power[k];
      }
      if (pitch >= 0) {
        aChroma[pitch] += x.power[k];
        bChroma[pitch] += y.power[k];
      }
    }
  }
  const xMel = normalize(aMel);
  const yMel = normalize(bMel);
  const xChroma = normalize(aChroma);
  const yChroma = normalize(bChroma);
  const melDistance = xMel.reduce((s, v, i) => s + Math.abs(Math.log(v + 1e-8) - Math.log(yMel[i] + 1e-8)), 0) / 16;
  const chroma = xChroma.reduce((s, v, i) => s + Math.sqrt(v * yChroma[i]), 0);
  const sharedPower = [0, 0, 0];
  const totalPower = [0, 0, 0];
  for (let k = 1; k < bands.length; k++) {
    const band = bands[k].band;
    const weight = Math.sqrt(aPower[k] * bPower[k]);
    sharedPower[band] += (crossReal[k] ** 2 + crossImag[k] ** 2) / (weight + epsilon);
    totalPower[band] += weight;
  }
  return [melDistance, chroma, shared / Math.max(1, union),
    ...sharedPower.map((power, band) => power / (totalPower[band] + epsilon))];
}

function segmentComparison(a: Float32Array, b: Float32Array, lag: number, segmentScores: Float64Array[], localLags: number[]) {
  const levels = [];
  const start = Math.max(0, -lag);
  const frames = a.length - Math.abs(lag);
  for (let i = 0; i < 4; i++) {
    let x = 0;
    let y = 0;
    const end = start + Math.floor((i + 1) * frames / 4);
    for (let j = start + Math.floor(i * frames / 4); j < end; j++) {
      x += a[j] ** 2;
      y += b[j + lag] ** 2;
    }
    levels.push(10 * Math.log10((y + 1e-12) / (x + 1e-12)));
  }
  const agreement = localLags.filter((local, i) =>
    Math.abs(local - lag) <= 2 && segmentScores[i][local + maxLag] >= 0.35).length / 4;
  const correlation = segmentScores.reduce((sum, scores) => sum + scores[maxLag + lag], 0) / 4;
  const mean = levels.reduce((sum, value) => sum + value, 0) / 4;
  const sd = Math.sqrt(levels.reduce((sum, value) => sum + (value - mean) ** 2, 0) / 4);
  return { agreement, correlation, mean, sd };
}

function peakIndices(scores: Float64Array) {
  const peaks: number[] = [];
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] > (scores[i - 1] ?? -1) && scores[i] >= (scores[i + 1] ?? -1)) peaks.push(i);
  }
  return peaks.sort((a, b) => scores[b] - scores[a] || Math.abs(a - maxLag) - Math.abs(b - maxLag) || a - b);
}

export function extractMatchingFeatures(a: DecodedAudio, b: DecodedAudio): MatchingFeatures | null {
  const x = matchingSignal(a);
  const y = matchingSignal(b);
  if (!x || !y) return null;
  const rms = (samples: Float32Array) => Math.sqrt(samples.reduce((sum, value) => sum + value ** 2, 0) / samples.length);
  if (Math.min(rms(x), rms(y)) < 1e-4) return { candidates: [], silent: true, ambiguous: true };
  const scores = correlation(x, y);
  const peaks = peakIndices(scores);
  const segmentScores = Array.from({ length: 4 }, (_, i) => {
    const start = i * x.length / 4;
    const end = start + x.length / 4;
    return correlation(x.subarray(start, end), y.subarray(start, end));
  });
  const localLags = segmentScores.map((scores) => peakIndices(scores)[0] - maxLag);
  const ratio = Math.min(10, scores[peaks[0]] / Math.max(scores[peaks[1]] ?? 0, 1e-9));
  const candidates = peaks.slice(0, 3).map((index) => {
    const lag = index - maxLag;
    const segment = segmentComparison(x, y, lag, segmentScores, localLags);
    return {
      lagSeconds: lag / MATCH_RATE,
      features: [scores[index], ratio, segment.agreement, segment.correlation, ...spectralComparison(x, y, lag),
        segment.mean, segment.sd],
    };
  });
  return { candidates, silent: false, ambiguous: ratio < 1.05 || Math.abs(candidates[0].lagSeconds) === 0.5 };
}
