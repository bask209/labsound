// Windowed sinc centred at a fractional position in input-sample units.
function besselI0(x: number): number {
  const quarterSquare = x * x / 4;
  let sum = 1;
  let term = 1;
  for (let k = 1; term > Number.EPSILON * sum; k++) {
    term *= quarterSquare / (k * k);
    sum += term;
  }
  return sum;
}

export function kaiserSinc(radius: number, cutoff: number, beta: number, phase: number): Float64Array {
  const taps = new Float64Array(2 * radius + 1);
  if (cutoff === 0.5 && (phase === 0 || phase === 1)) {
    taps[radius + phase] = 1;
    return taps;
  }
  const windowScale = 1 / besselI0(beta);
  let sum = 0;
  for (let j = 0; j < taps.length; j++) {
    const distance = j - radius - phase;
    if (Math.abs(distance) > radius) continue;
    const angle = 2 * Math.PI * cutoff * distance;
    const lowpass = distance === 0 ? 2 * cutoff : Math.sin(angle) / (Math.PI * distance);
    const relative = distance / radius;
    const window = besselI0(beta * Math.sqrt(1 - relative * relative)) * windowScale;
    taps[j] = lowpass * window;
    sum += taps[j];
  }
  for (let j = 0; j < taps.length; j++) taps[j] /= sum;
  return taps;
}

export function sincDot(
  x: Float32Array,
  first: number,
  taps: Float64Array,
  start = 0,
  end = x.length,
): number {
  let sum = 0;
  const lo = Math.max(0, start - first);
  const hi = Math.min(taps.length, end - first);
  for (let j = lo; j < hi; j++) sum += taps[j] * x[first + j];
  return sum;
}
