import { expect, it } from 'vitest';
import { kaiserSinc, sincDot } from '../../src/lib/dsp/sinc';
import { truePeakIn } from '../../src/lib/loudness/truePeak';

/** Every phase at every sample, with no shortcuts. */
function plain(x: Float32Array, factor: 4 | 8, start: number, end: number): number {
  let peak = 0;
  for (let i = start; i < end; i++) peak = Math.max(peak, Math.abs(x[i]));
  for (let n = 1; n < factor; n++) {
    const taps = kaiserSinc(32, 0.5, 8.6, n / factor);
    for (let i = start; i < end; i++) peak = Math.max(peak, Math.abs(sincDot(x, i - 32, taps, start, end)));
  }
  return peak;
}
const samplePeak = (x: Float32Array, start: number, end: number) => x.subarray(start, end).reduce((m, v) => Math.max(m, Math.abs(v)), 0);

function signals(): [string, Float32Array][] {
  let seed = 7;
  const noise = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x3fffffff - 1; };
  const make = (f: (i: number) => number, n = 3001) => Float32Array.from({ length: n }, (_, i) => f(i));
  return [
    ['noise', make(() => 0.6 * noise())],
    ['quarter-rate sine at 45°', make((i) => 0.7 * Math.sin(Math.PI * i / 2 + Math.PI / 4))],
    ['clipped tone', make((i) => Math.max(-0.5, Math.min(0.5, Math.sin(i * 0.31))))],
    ['alternating burst in silence', make((i) => (i > 1500 && i < 1530 ? (i % 2 ? 0.9 : -0.9) * noise() : 0.001 * noise()))],
    ['peak at the very edge', make((i) => (i < 3 || i > 2997 ? 0.8 : 0.01 * noise()))],
    ['shorter than the filter', make(() => noise(), 21)],
    ['silence', make(() => 0, 500)],
  ];
}

it.each([4, 8] as const)('finds the same peak as evaluating every phase at every sample (%ix)', (factor) => {
  for (const [name, x] of signals()) {
    for (const [start, end] of [[0, x.length], [Math.floor(x.length / 3), Math.floor(x.length * 0.9)]]) {
      const expected = plain(x, factor, start, end);
      // In uneven pieces, as the loudness meter calls it.
      let got = samplePeak(x, start, end);
      for (let at = start; at < end; at += 441) got = truePeakIn(x, factor, at, Math.min(end, at + 441), start, end, got);
      expect(Math.abs(got - expected), `${name} ${start}-${end}`).toBeLessThan(1e-12);
    }
  }
});
