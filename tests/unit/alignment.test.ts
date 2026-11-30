import { expect, it } from 'vitest';
import { applyLag, estimateLag } from '../../src/lib/alignment/index.ts';

const sampleRate = 48000;
function noise(length: number, seed: number): Float32Array {
  return Float32Array.from({ length }, () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 31 - 1;
  });
}

it.each([-45, 51])('finds an integer lag of %i samples with unequal lengths', lag => {
  const reference = noise(4096, 4);
  const candidate = Float32Array.from({ length: 3800 }, (_, i) =>
    0.32 * (reference[i - lag] ?? 0) + 0.125);
  const result = estimateLag(reference, candidate, sampleRate, { maxLagSamples: 120 });
  expect(result).toMatchObject({
    coarseLag: lag, fineLag: lag, referenceId: 'ref', candidateId: 'cand',
    polarityInverted: false, status: 'aligned-provenance-unknown',
    overlap: { start: Math.max(0, -lag), end: Math.min(4096, 3800 - lag), sampleRate },
  });
  expect(result.peakCorrelation).toBeCloseTo(1, 12);
  expect(result.lagUncertainty).toBeGreaterThan(0);
});

it('recovers gain, polarity and lag in additive noise', () => {
  const ref = noise(4096, 4);
  const perturbation = noise(ref.length, 17);
  const cand = Float32Array.from(ref, (_, i) => -0.45 * (ref[i - 18] ?? 0) + 0.04 * perturbation[i]);
  const result = estimateLag(ref, cand, sampleRate, { maxLagSamples: 100 });
  expect(result.status).toBe('aligned-provenance-unknown');
  expect(result.coarseLag).toBe(18);
  expect(Math.abs(result.fineLag - 18)).toBeLessThan(0.02);
  expect(result.polarityInverted).toBe(true);
  expect(result.peakCorrelation).toBeLessThan(-0.99);
});

// Generate both records by direct inverse Fourier synthesis. Delay is applied
// as exp(-2πik·delay/N) to each independent complex bin before synthesis.
function fractionalPair(delay: number): [Float32Array, Float32Array] {
  const n = 2048;
  const spectrum = noise(406, 1729);
  const ref = new Float64Array(n);
  const cand = new Float64Array(n);
  for (let k = 3; k < spectrum.length / 2; k++) {
    const omega = 2 * Math.PI * k / n;
    const real = spectrum[2 * k] / 25;
    const imag = spectrum[2 * k + 1] / 25;
    const rotatedReal = real * Math.cos(omega * delay) + imag * Math.sin(omega * delay);
    const rotatedImag = imag * Math.cos(omega * delay) - real * Math.sin(omega * delay);
    for (let i = 0; i < n; i++) {
      const c = Math.cos(omega * i);
      const s = Math.sin(omega * i);
      ref[i] += 2 * (real * c - imag * s);
      cand[i] += 2 * (rotatedReal * c - rotatedImag * s);
    }
  }
  return [Float32Array.from(ref), Float32Array.from(cand)];
}

it.each([11.36, -6.28])('estimates and applies a Fourier-domain fractional delay of %s samples', lag => {
  const [ref, cand] = fractionalPair(lag);
  const result = estimateLag(ref, cand, sampleRate, { maxLagSamples: 40 });
  const lagError = Math.abs(result.fineLag - lag);
  expect(result.status).toBe('aligned-provenance-unknown');
  expect(lagError).toBeLessThan(0.025);
  expect(lagError).toBeLessThan(result.lagUncertainty);
  const restored = applyLag(cand, -lag);
  let noisePower = 0;
  let signalPower = 0;
  for (let i = 100; i < ref.length - 100; i++) {
    noisePower += (ref[i] - restored[i]) ** 2;
    signalPower += ref[i] ** 2;
  }
  const residualDb = 10 * Math.log10(noisePower / signalPower);
  if (process.env.LABSOUND_ENGINE_METRICS === '1') {
    console.info('Fractional alignment', { lag, measured: result.fineLag, lagError, residualDb });
  }
  expect(residualDb).toBeLessThan(-95);
});

it('applies both signs of integer lag with zero extension', () => {
  expect([...applyLag(Float32Array.of(1, 2, 3, 4), 2)]).toEqual([0, 0, 1, 2]);
  expect([...applyLag(Float32Array.of(1, 2, 3, 4), -2)]).toEqual([3, 4, 0, 0]);
});

it('flags a periodic tone and silence as uncertain', () => {
  const tone = Float32Array.from({ length: 4096 }, (_, i) => Math.sin(2 * Math.PI * i / 48));
  expect(estimateLag(tone, tone, sampleRate, { maxLagSamples: 120 })).toMatchObject({
    status: 'uncertain', reasonCodes: expect.arrayContaining(['align.reason.periodic']),
  });
  expect(estimateLag(tone, new Float32Array(tone.length), sampleRate, { maxLagSamples: 60 })).toMatchObject({
    status: 'uncertain', reasonCodes: ['align.reason.silent'],
  });
});

it('rejects unrelated noise and does not extend the bounded lag search', () => {
  const ref = noise(4096, 1);
  const unrelated = noise(ref.length, 25);
  expect(estimateLag(ref, unrelated, sampleRate, { maxLagSamples: 70 })).toMatchObject({
    status: 'incompatible', reasonCodes: ['align.reason.lowCorrelation'],
  });
  const cand = Float32Array.from(ref, (_, i) => ref[i - 30] ?? 0);
  const atBoundary = estimateLag(ref, cand, sampleRate, { maxLagSamples: 30 });
  expect(atBoundary).toMatchObject({ coarseLag: 30, status: 'uncertain', reasonCodes: ['align.reason.searchBoundary'] });
  expect(estimateLag(ref, cand, sampleRate, { maxLagSamples: 18 }).status).toBe('incompatible');
});
