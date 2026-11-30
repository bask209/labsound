import type { AnalysisConfig, WindowName } from '../../contracts/index.ts';
import { fftPlan, fftRadix2 } from './fft-core.ts';
import { makeWindow } from './window.ts';

// A 512-entry table bounds the log1p quadratic remainder by 1/(3·512^3).
const mantissaScales = Float64Array.from({ length: 512 }, (_, i) => 2 ** -52 / (1 + i / 512));
const mantissaLogs = Float64Array.from({ length: 512 }, (_, i) => 10 * Math.log10(1 + i / 512));
const octaveDb = 10 * Math.log10(2);
const nepersToDb = 10 * Math.LOG10E;

function createDbWriter(powers: Float64Array, dbFloor: number, fast: boolean) {
  if (!fast) {
    return (output: Float32Array | Float64Array, offset: number) => {
      for (let k = 0; k < powers.length; k++) {
        output[offset + k] = Math.max(dbFloor, 10 * Math.log10(powers[k]));
      }
    };
  }
  const floorPower = 10 ** (dbFloor / 10);
  const words = new Uint32Array(powers.buffer);
  powers[0] = 1;
  const highWord = words[0] === 0 ? 1 : 0;
  const lowWord = 1 - highWord;
  return (output: Float32Array | Float64Array, offset: number) => {
    for (let k = 0; k < powers.length; k++) {
      const value = powers[k];
      if (value <= floorPower) {
        output[offset + k] = dbFloor;
        continue;
      }
      const word = words[2 * k + highWord];
      const exponent = word >>> 20;
      if (exponent === 0 || exponent === 2047) {
        output[offset + k] = 10 * Math.log10(value);
        continue;
      }
      const index = (word >>> 11) & 511;
      const residual = (word & 0x7ff) * 2 ** 32 + words[2 * k + lowWord];
      const u = residual * mantissaScales[index];
      output[offset + k] = (exponent - 1023) * octaveDb + mantissaLogs[index] + nepersToDb * u * (1 - u / 2);
    }
  };
}

export function createSpectrumWriter(
  n: number,
  window: WindowName,
  sampleRate: number,
  scaling: AnalysisConfig['scaling'],
  dbFloor: number,
  float32Output = false,
) {
  if (!Number.isInteger(n) || n < 1 || n > 2 ** 31 || (n & (n - 1)) !== 0) {
    throw new RangeError('FFT size must be a positive power of two');
  }
  if (!Number.isFinite(sampleRate) || sampleRate <= 0) throw new RangeError('Invalid sample rate');

  const w = makeWindow(window, n);
  let sum = 0;
  let squares = 0;
  for (const coefficient of w) {
    sum += coefficient;
    squares += coefficient * coefficient;
  }
  const edgeScale = scaling === 'amplitude' ? 1 / (sum * sum) : 1 / (sampleRate * squares);
  const interiorScale = edgeScale * (scaling === 'amplitude' ? 4 : 2);
  const half = Math.floor(n / 2);
  const re = new Float64Array(half);
  const im = new Float64Array(half);
  const plan = fftPlan(Math.max(1, half));
  const evenWindow = new Float64Array(half);
  const oddWindow = new Float64Array(half);
  const indices = new Uint32Array(half);
  for (let k = 0; k < half; k++) {
    const i = 2 * plan.reverse[k];
    indices[k] = i;
    evenWindow[k] = w[i];
    oddWindow[k] = w[i + 1];
  }
  // Unpacking the real DFT uses W_N^k / 2, including the factor of -i.
  const middle = half / 2;
  const cosine = new Float64Array(middle);
  const sine = new Float64Array(middle);
  for (let k = 1; k < middle; k++) {
    cosine[k] = 0.5 * Math.cos(2 * Math.PI * k / n);
    sine[k] = -0.5 * Math.sin(2 * Math.PI * k / n);
  }

  const powers = new Float64Array(half + 1);
  const writeDb = createDbWriter(powers, dbFloor, float32Output);
  return (
    x: Float32Array | Float64Array,
    start: number,
    output: Float32Array | Float64Array,
    offset: number,
  ): void => {
    if (n === 1) {
      const sample = x[start] ?? 0;
      powers[0] = sample * sample * edgeScale;
      writeDb(output, offset);
      return;
    }

    // Pack the even and odd real samples into one N/2-point complex transform,
    // performing the FFT's bit reversal as part of the windowed load.
    if (start >= 0 && start + n <= x.length) {
      for (let k = 0; k < half; k++) {
        const i = start + indices[k];
        re[k] = x[i] * evenWindow[k];
        im[k] = x[i + 1] * oddWindow[k];
      }
    } else {
      for (let k = 0; k < half; k++) {
        const i = start + indices[k];
        re[k] = (x[i] ?? 0) * evenWindow[k];
        im[k] = (x[i + 1] ?? 0) * oddWindow[k];
      }
    }
    fftRadix2(re, im, plan, false);

    const dc = re[0] + im[0];
    const nyquist = re[0] - im[0];
    powers[0] = dc * dc * edgeScale;
    for (let k = 1; k < middle; k++) {
      const mirror = half - k;
      const evenRe = 0.5 * (re[k] + re[mirror]);
      const evenIm = 0.5 * (im[k] - im[mirror]);
      const oddRe = im[k] + im[mirror];
      const oddIm = re[mirror] - re[k];
      const rotatedRe = cosine[k] * oddRe - sine[k] * oddIm;
      const rotatedIm = sine[k] * oddRe + cosine[k] * oddIm;
      const real = evenRe + rotatedRe;
      const imag = evenIm + rotatedIm;
      powers[k] = (real * real + imag * imag) * interiorScale;
      const mirrorRe = evenRe - rotatedRe;
      const mirrorIm = evenIm - rotatedIm;
      powers[mirror] = (mirrorRe * mirrorRe + mirrorIm * mirrorIm) * interiorScale;
    }
    if (half > 1) {
      powers[middle] = (re[middle] ** 2 + im[middle] ** 2) * interiorScale;
    }
    powers[half] = nyquist * nyquist * edgeScale;
    writeDb(output, offset);
  };
}
