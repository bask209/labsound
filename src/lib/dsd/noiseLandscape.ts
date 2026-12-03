import { fftComplex } from '../dsp/fft';
import { createNoiseShapingModulator, type NoiseShapingOrder } from './modulator';

export const DSD_RATE = 2_822_400;
export const DSD_LOW = 20;
export const DSD_HIGH = DSD_RATE / 2;
export const DSD_AUDIBLE = 20_000;
export const DSD_ORDERS = [1, 2, 3, 4, 5] as const;
export const PSD_FLOOR = -300;
export const PSD_CEILING = -40;
const FFT_SIZE = 2 ** 18;
const AVERAGES = 8;
const WARMUP = 4096;
const INPUT = 0.03125;
const BANDS_PER_DECADE = 24;
export const LANDSCAPE_WORK_BYTES = (3 * FFT_SIZE + FFT_SIZE / 2 + 1) * Float64Array.BYTES_PER_ELEMENT + 262_144;

export interface NoiseLandscapeData {
  frequency: Float64Array;
  levels: Float64Array[];
}

export function measureNoiseShape(order: NoiseShapingOrder) {
  // One repeatable threshold sequence at each order. It disrupts idle tones while
  // the exact one-bit output remains the signal entering the periodograms.
  let seed = 0xdbc37a1b;
  const next = createNoiseShapingModulator(order, () => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) / 2 ** 32 - 0.5) * 1.25;
  });
  for (let i = 0; i < WARMUP; i++) next(INPUT);

  const window = Float64Array.from({ length: FFT_SIZE }, (_, i) =>
    (0.5 - 0.5 * Math.cos(2 * Math.PI * i / FFT_SIZE)) ** 4);
  const sumSquared = window.reduce((sum, v) => sum + v * v, 0);
  const bins = new Float64Array(FFT_SIZE / 2 + 1);
  const re = new Float64Array(FFT_SIZE), im = new Float64Array(FFT_SIZE);
  for (let block = 0; block < AVERAGES; block++) {
    for (let i = 0; i < FFT_SIZE; i++) re[i] = (2 * next(INPUT) - 1 - INPUT) * window[i];
    im.fill(0);
    fftComplex(re, im);
    for (let i = 1; i < bins.length; i++) {
      const sided = i === FFT_SIZE / 2 ? 1 : 2;
      bins[i] += sided * (re[i] * re[i] + im[i] * im[i]) / (DSD_RATE * sumSquared * AVERAGES);
    }
  }

  const frequency: number[] = [], levels: number[] = [];
  const resolution = DSD_RATE / FFT_SIZE;
  let first = Math.ceil(DSD_LOW / resolution);
  while (first < bins.length) {
    const band = Math.floor(BANDS_PER_DECADE * Math.log10(first * resolution / DSD_LOW));
    const end = Math.min(bins.length, Math.max(first + 1,
      Math.ceil(DSD_LOW * 10 ** ((band + 1) / BANDS_PER_DECADE) / resolution)));
    let power = 0;
    for (let i = first; i < end; i++) power += bins[i];
    frequency.push(resolution * Math.sqrt(first * (end - 1)));
    levels.push(Math.max(PSD_FLOOR, 10 * Math.log10(power / (end - first))));
    first = end;
  }
  return { frequency: Float64Array.from(frequency), levels: Float64Array.from(levels) };
}

export function noiseCsv(data: NoiseLandscapeData) {
  return [
    'frequency_hz,modulator_order,level_dbfs_per_hz',
    ...data.levels.flatMap((levels, order) => Array.from(levels, (level, i) =>
      `${data.frequency[i]},${order + 1},${level}`)),
  ].join('\n');
}
