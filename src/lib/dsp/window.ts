import type { WindowName } from '../../contracts/index.ts';

const coefficients: Record<WindowName, readonly number[]> = {
  rectangular: [1],
  hann: [0.5, -0.5],
  hamming: [0.54, -0.46],
  blackman: [0.42, -0.5, 0.08],
  'blackman-harris': [0.35875, -0.48829, 0.14128, -0.01168],
  flattop: [0.21557895, -0.41663158, 0.277263158, -0.083578947, 0.006947368],
};

export function makeWindow(name: WindowName, n: number, periodic = true): Float64Array {
  if (!Number.isSafeInteger(n) || n < 0) throw new RangeError('Invalid window length');
  const terms = coefficients[name];
  if (!terms) throw new RangeError('Unknown window');
  const w = new Float64Array(n);
  if (n === 1 || terms.length === 1) return w.fill(1);
  const step = 2 * Math.PI / (periodic ? n : n - 1);
  for (let i = 0; i < n; i++) {
    const angle = step * i;
    let value = terms[0];
    for (let j = 1; j < terms.length; j++) value += terms[j] * Math.cos(j * angle);
    w[i] = value;
  }
  return w;
}

export function coherentGain(w: Float64Array): number {
  let sum = 0;
  for (const value of w) sum += value;
  return sum / w.length;
}

export function enbwBins(w: Float64Array): number {
  let sum = 0;
  let squares = 0;
  for (const value of w) {
    sum += value;
    squares += value * value;
  }
  return w.length * squares / (sum * sum);
}
