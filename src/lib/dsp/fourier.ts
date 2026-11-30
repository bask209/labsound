type Shape = 'sine' | 'square' | 'triangle' | 'sawtooth';
interface Partial {
  n: number;
  amp: number;
  phase: number;
}

export function seriesCoefficients(shape: Shape, harmonics: number): Partial[] {
  if (!Number.isSafeInteger(harmonics) || harmonics < 0) throw new RangeError('Invalid harmonic count');
  const partials: Partial[] = [];
  const last = shape === 'sine' ? Math.min(1, harmonics) : harmonics;
  const step = shape === 'square' || shape === 'triangle' ? 2 : 1;
  for (let n = 1; n <= last; n += step) {
    switch (shape) {
      case 'sine':
        partials.push({ n, amp: 1, phase: 0 });
        break;
      case 'square':
        partials.push({ n, amp: 4 / (Math.PI * n), phase: 0 });
        break;
      case 'triangle':
        partials.push({ n, amp: 8 / (Math.PI * n) ** 2, phase: n % 4 === 1 ? 0 : Math.PI });
        break;
      case 'sawtooth':
        partials.push({ n, amp: 2 / (Math.PI * n), phase: n % 2 === 1 ? 0 : Math.PI });
        break;
    }
  }
  return partials;
}

export function synthesize(
  partials: readonly Partial[],
  f0: number,
  sampleRate: number,
  length: number,
): Float64Array {
  if (!Number.isFinite(f0) || f0 < 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    throw new RangeError('Invalid synthesis frequency or sample rate');
  }
  if (!Number.isSafeInteger(length) || length < 0) throw new RangeError('Invalid synthesis length');
  const output = new Float64Array(length);
  for (const { n, amp, phase } of partials) {
    const frequency = n * f0;
    if (Math.abs(frequency) > sampleRate / 2) continue;
    const angle = 2 * Math.PI * frequency / sampleRate;
    for (let i = 0; i < length; i++) output[i] += amp * Math.sin(angle * i + phase);
  }
  return output;
}
