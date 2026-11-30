import { DB_FLOOR, type WindowName } from '../../contracts/index.ts';
import { createSpectrumWriter } from './spectral-frame.ts';

export function amplitudeSpectrumDb(
  x: Float32Array | Float64Array,
  sampleRate: number,
  opts: { window: WindowName; fftSize?: number; dbFloor?: number },
): { freqs: Float64Array; db: Float64Array } {
  const n = opts.fftSize ?? 2 ** Math.ceil(Math.log2(Math.max(1, x.length)));
  const write = createSpectrumWriter(n, opts.window, sampleRate, 'amplitude', opts.dbFloor ?? DB_FLOOR);
  const freqs = new Float64Array(Math.floor(n / 2) + 1);
  const db = new Float64Array(freqs.length);
  for (let k = 0; k < freqs.length; k++) freqs[k] = k * sampleRate / n;
  write(x, 0, db, 0);
  return { freqs, db };
}
