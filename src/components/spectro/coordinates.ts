import type { Spectrogram } from '../../contracts';

export function plotExtent(spec: Spectrogram, sourceDuration: number): number {
  return sourceDuration || spec.config.hopSize / spec.sampleRate;
}

/** Nearest centre, choosing the later frame at a midpoint unless it is an exclusive edge. */
export function frameAtTime(spec: Spectrogram, time: number, exclusive = false): number {
  const { frameCentres, frames, sampleRate } = spec;
  let first = 0, last = frames - 1;
  while (first < last) {
    const mid = Math.floor((first + last) / 2);
    const boundary = (frameCentres[mid] + frameCentres[mid + 1]) / (2 * sampleRate);
    if (time < boundary || (exclusive && time === boundary)) last = mid;
    else first = mid + 1;
  }
  return first;
}

export function framesInPixel(spec: Spectrogram, pixel: number, width: number, extent: number): [number, number] {
  return [
    frameAtTime(spec, pixel / width * extent),
    frameAtTime(spec, (pixel + 1) / width * extent, true),
  ];
}

export function visibleBin(spec: Spectrogram, hz: number, log: boolean): number {
  const bin = Math.round((hz / (spec.sampleRate / 2)) * (spec.bins - 1));
  return Math.min(spec.bins - 1, Math.max(log ? 1 : 0, bin));
}

export function frequencyAtRow(fraction: number, min: number, max: number): number {
  return min > 0 ? min * Math.pow(max / min, 1 - fraction) : max * (1 - fraction);
}
