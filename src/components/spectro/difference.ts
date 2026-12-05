import type { Locale, Spectrogram } from '../../contracts';
import { formatFixed, translate } from '../../lib/i18n';

export interface DifferenceSpectrogram extends Spectrogram {
  /** −1 for an upper bound, +1 for a lower bound, 0 otherwise. NaN levels are unavailable. */
  bounds: Int8Array;
}

export function differenceSpectrogram(master: Spectrogram, encoded: Spectrogram, floor: number): DifferenceSpectrogram {
  const db = new Float32Array(master.db.length);
  const bounds = new Int8Array(db.length);
  for (let i = 0; i < db.length; i++) {
    const a = master.db[i], b = encoded.db[i];
    const floorA = a <= floor, floorB = b <= floor;
    db[i] = floorA && floorB ? NaN : Math.max(b, floor) - Math.max(a, floor);
    bounds[i] = Number(floorA) - Number(floorB);
  }
  return { ...master, db, bounds };
}

export function differenceReadout(level: number, bound: number, locale: Locale): string {
  if (Number.isNaN(level)) return translate(locale, 'spectro.differenceUnavailable');
  if (bound < 0) return `≤ ${formatFixed(Math.ceil(level * 10) / 10, 1, locale)} dB`;
  if (bound > 0) return `≥ ${formatFixed(Math.floor(level * 10) / 10, 1, locale)} dB`;
  return `${formatFixed(level, 1, locale)} dB`;
}

/** Equal magnitudes keep the first cell in frame then bin order, independent of sign. */
export function poolSpectroPixel(spec: Spectrogram, firstFrame: number, lastFrame: number, firstBin: number, lastBin: number, diverging: boolean): number {
  let level = NaN;
  let largest = -Infinity;
  for (let fr = firstFrame; fr <= lastFrame; fr++) {
    const base = fr * spec.bins;
    for (let b = firstBin; b <= lastBin; b++) {
      const value = spec.db[base + b];
      const score = diverging ? Math.abs(value) : value;
      if (score > largest) {
        largest = score;
        level = value;
      }
    }
  }
  return level;
}
