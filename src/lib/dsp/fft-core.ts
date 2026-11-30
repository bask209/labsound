interface FftPlan {
  reverse: Uint32Array;
  cosine: Float64Array;
  sine: Float64Array;
}

const plans = new Map<number, FftPlan>();
// Large analysis requests must not leave a large permanent cache behind.
const maxCachedSize = 2 ** 18;

export function fftPlan(n: number): FftPlan {
  if (n < 1 || n > 2 ** 31 || (n & (n - 1)) !== 0) {
    throw new RangeError('FFT size must be a positive power of two');
  }
  const existing = plans.get(n);
  if (existing) return existing;

  const reverse = new Uint32Array(n);
  const cosine = new Float64Array(3 * n / 4);
  const sine = new Float64Array(cosine.length);
  for (let k = 1; k < n; k++) {
    reverse[k] = (reverse[k >> 1] >> 1) + ((k & 1) ? n / 2 : 0);
  }
  for (let k = 0; k < cosine.length; k++) {
    const angle = -2 * Math.PI * k / n;
    cosine[k] = Math.cos(angle);
    sine[k] = Math.sin(angle);
  }

  const plan = { reverse, cosine, sine };
  if (n <= maxCachedSize) plans.set(n, plan);
  return plan;
}

export function fftRadix2(
  re: Float64Array,
  im: Float64Array,
  { cosine, sine }: FftPlan,
  inverse: boolean,
): void {
  const n = re.length;
  const sign = inverse ? -1 : 1;
  if (n === 2) {
    const real = re[1];
    const imag = im[1];
    re[1] = re[0] - real;
    im[1] = im[0] - imag;
    re[0] += real;
    im[0] += imag;
  }
  // The first two radix-2 stages only rotate by 1 or ±i.
  for (let i = 0; i + 3 < n; i += 4) {
    const r02 = re[i] + re[i + 1];
    const r13 = re[i] - re[i + 1];
    const i02 = im[i] + im[i + 1];
    const i13 = im[i] - im[i + 1];
    const r2 = re[i + 2] + re[i + 3];
    const i2 = im[i + 2] + im[i + 3];
    const r3 = sign * (im[i + 2] - im[i + 3]);
    const i3 = sign * (re[i + 3] - re[i + 2]);
    re[i] = r02 + r2;
    im[i] = i02 + i2;
    re[i + 1] = r13 + r3;
    im[i + 1] = i13 + i3;
    re[i + 2] = r02 - r2;
    im[i + 2] = i02 - i2;
    re[i + 3] = r13 - r3;
    im[i + 3] = i13 - i3;
  }
  let span = 16;
  for (; span <= n; span *= 4) {
    const quarter = span / 4;
    const stride = n / span;
    for (let start = 0; start < n; start += span) {
      const end = start + quarter;
      // Fuse two radix-2 passes. Combine the successive rotations on the
      // fourth input, so the pair only loads and stores each value once.
      for (let a = start, b = end, c = end + quarter, d = c + quarter, k = 0;
        a < end; a++, b++, c++, d++, k += stride) {
        const w1r = cosine[k], w1i = sign * sine[k];
        const w2r = cosine[2 * k], w2i = sign * sine[2 * k];
        const w3r = cosine[3 * k], w3i = sign * sine[3 * k];
        const br = w2r * re[b] - w2i * im[b];
        const bi = w2r * im[b] + w2i * re[b];
        const cr = w1r * re[c] - w1i * im[c];
        const ci = w1r * im[c] + w1i * re[c];
        const dr = w3r * re[d] - w3i * im[d];
        const di = w3r * im[d] + w3i * re[d];
        const evenReal = re[a] + br;
        const evenImag = im[a] + bi;
        const oddReal = re[a] - br;
        const oddImag = im[a] - bi;
        const sumReal = cr + dr;
        const sumImag = ci + di;
        const rotatedReal = sign * (ci - di);
        const rotatedImag = sign * (dr - cr);
        re[a] = evenReal + sumReal;
        im[a] = evenImag + sumImag;
        re[c] = evenReal - sumReal;
        im[c] = evenImag - sumImag;
        re[b] = oddReal + rotatedReal;
        im[b] = oddImag + rotatedImag;
        re[d] = oddReal - rotatedReal;
        im[d] = oddImag - rotatedImag;
      }
    }
  }
  if (span / 2 === n) {
    const half = n / 2;
    for (let a = 0, b = half; a < half; a++, b++) {
      const c = cosine[a];
      const s = sign * sine[a];
      const real = c * re[b] - s * im[b];
      const imag = c * im[b] + s * re[b];
      re[b] = re[a] - real;
      im[b] = im[a] - imag;
      re[a] += real;
      im[a] += imag;
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}
