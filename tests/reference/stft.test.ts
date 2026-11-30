import { it, expect } from 'vitest';
import type { AnalysisConfig } from '../../src/contracts';
import { stft } from '../../src/lib/dsp/stft';
import cases from '../../fixtures/golden/stft.json';
import { closeArray } from './check';

it.each(cases)('$id indices abs=$indexTol, row-major ordinates ±$dbTol dB', f => {
  const cfg: AnalysisConfig = {
    fftSize: f.fftSize, hopSize: f.hopSize, window: 'hann', scaling: f.scaling as AnalysisConfig['scaling'],
    center: f.center, dbFloor: f.dbFloor,
  };
  const s = stft(Float32Array.from(f.x), f.fs, cfg);
  expect(s.config).toEqual(cfg);
  expect(s.sampleRate).toBe(f.fs);
  expect(s.frames).toBe(f.centres.length);
  expect(s.bins).toBe(cfg.fftSize / 2 + 1);
  closeArray(s.frameCentres, f.centres, f.indexTol);
  closeArray(s.db, f.db, f.dbTol);
  const active = [], peaks = [];
  for (let i = 0; i < s.frames; i++) {
    const row = s.db.subarray(i * s.bins, (i + 1) * s.bins);
    const peak = Math.max(...row);
    if (peak > cfg.dbFloor) active.push(i);
    peaks.push(row.indexOf(peak));
  }
  if (f.id.startsWith('impulse')) closeArray(active, f.activeFrames, f.indexTol);
  if (f.peaks.length) closeArray(peaks, f.peaks, f.indexTol);
});
