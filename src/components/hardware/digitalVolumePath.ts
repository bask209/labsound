import { quantize } from '../../lib/dsp/quantize';

export function digitalVolumePath(ch: Float32Array[], attDb: number, bits: number, dither: boolean, seed = 1) {
  const down = 10 ** (-attDb / 20), up = 1 / down;
  let se = 0, ss = 0;
  const out = ch.map((c, k) => {
    const q = quantize(Float64Array.from(c, (v) => v * down), bits, { dither: dither ? 'tpdf' : 'none', seed: seed + k }).y;
    const y = new Float32Array(c.length);
    for (let i = 0; i < c.length; i++) { y[i] = q[i] * up; const e = y[i] - c[i]; se += e * e; ss += c[i] * c[i]; }
    return y;
  });
  // Signal-to-error ratio: +∞ for identical samples, null when there is no signal (never an invented floor).
  return { out, snrDb: ss === 0 ? null : se === 0 ? Infinity : 10 * Math.log10(ss / se) };
}
