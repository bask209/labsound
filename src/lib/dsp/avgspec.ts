import { createSpectrumWriter } from './spectral-frame';

const cfg = { fftSize: 4096, hopSize: 1024, window: 'hann', scaling: 'amplitude', center: false, dbFloor: -200 } as const;
const BATCH_FRAMES = 32;

export interface AveragedSpectrum {
  freqs: Float64Array;
  db: Float64Array;
  frames: number;
  cfg: typeof cfg;
}

/** FFT scratch, one Float32 frame, power accumulator and output bins. */
export const averageSpectrumScratchBytes = cfg.fftSize * 64;

/** Power-average Hann STFT frames, yielding between batches for worker cancellation. */
export function* averageSpectrumBatches(x: Float32Array, sr: number): Generator<number, AveragedSpectrum | null, void> {
  const { fftSize, hopSize, window, scaling, dbFloor } = cfg;
  if (x.length < fftSize) return null;
  const frames = 1 + Math.floor((x.length - fftSize) / hopSize);
  const bins = fftSize / 2 + 1;
  const write = createSpectrumWriter(fftSize, window, sr, scaling, dbFloor, true);
  const frameDb = new Float32Array(bins);
  const power = new Float64Array(bins);
  for (let frame = 0; frame < frames; frame++) {
    if (frame && frame % BATCH_FRAMES === 0) yield frame / frames;
    write(x, frame * hopSize, frameDb, 0);
    for (let bin = 0; bin < bins; bin++) power[bin] += Math.pow(10, frameDb[bin] / 10);
  }
  const freqs = new Float64Array(bins), db = new Float64Array(bins);
  for (let bin = 0; bin < bins; bin++) {
    freqs[bin] = bin * sr / fftSize;
    db[bin] = 10 * Math.log10(power[bin] / frames + 1e-30);
  }
  return { freqs, db, frames, cfg: { ...cfg } };
}

/** Synchronous entry point for bounded excerpts elsewhere in the museum. */
export function averageSpectrum(x: Float32Array, sr: number): AveragedSpectrum | null {
  const batches = averageSpectrumBatches(x, sr);
  let step = batches.next();
  while (!step.done) step = batches.next();
  return step.value;
}

/**
 * Upper band edge: the highest frequency whose averaged level is within `dropDb` of the spectrum's maximum
 * (ignoring DC). A descriptive heuristic, not a codec detector: band-limited recordings also have low edges.
 */
export function bandEdge(freqs: Float64Array, db: Float64Array, dropDb = 60): number {
  let max = -Infinity; for (let b = 1; b < db.length; b++) max = Math.max(max, db[b]);
  if (!(max > -190)) return 0; // silence sits on the -200 dB floor, where every bin would qualify
  for (let b = db.length - 1; b > 0; b--) if (db[b] >= max - dropDb) return freqs[b];
  return 0;
}
