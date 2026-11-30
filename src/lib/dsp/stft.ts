import type { AnalysisConfig, Spectrogram } from '../../contracts/index.ts';
import { createSpectrumWriter } from './spectral-frame.ts';

export function stft(x: Float32Array, sampleRate: number, cfg: AnalysisConfig): Spectrogram {
  const n = cfg.fftSize;
  const hop = cfg.hopSize;
  if (!Number.isSafeInteger(hop) || hop <= 0) throw new RangeError('Invalid STFT hop size');
  const write = createSpectrumWriter(n, cfg.window, sampleRate, cfg.scaling, cfg.dbFloor, true);
  const frames = Math.max(0, 1 + Math.floor((x.length - (cfg.center ? 0 : n)) / hop));
  const half = Math.floor(n / 2);
  const bins = half + 1;
  const db = new Float32Array(frames * bins);
  const frameCentres = new Float64Array(frames);
  for (let frame = 0; frame < frames; frame++) {
    const start = frame * hop - (cfg.center ? half : 0);
    frameCentres[frame] = start + half;
    write(x, start, db, frame * bins);
  }
  return { config: { ...cfg }, sampleRate, frames, bins, db, frameCentres };
}
