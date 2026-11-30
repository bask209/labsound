export function mulberry32(seed: number): () => number {
  let state = seed | 0;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let value = Math.imul(state ^ (state >>> 15), state | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 2 ** 32;
  };
}

export function quantize(
  x: Float64Array,
  bits: number,
  opts?: { dither?: 'none' | 'tpdf'; seed?: number },
): { codes: Int32Array; y: Float64Array } {
  if (!Number.isInteger(bits) || bits < 1 || bits > 32) throw new RangeError('Invalid PCM bit depth');
  const scale = 2 ** (bits - 1);
  const codes = new Int32Array(x.length);
  const y = new Float64Array(x.length);
  const rng = opts?.dither === 'tpdf' ? mulberry32(opts.seed ?? 0) : undefined;
  for (let i = 0; i < x.length; i++) {
    const dither = rng ? rng() + rng() - 1 : 0;
    codes[i] = Math.max(-scale, Math.min(scale - 1, Math.round(x[i] * scale + dither)));
    y[i] = codes[i] / scale;
  }
  return { codes, y };
}
