import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AlignmentResult, Spectrogram } from '../../src/contracts';
import { AUTO_WORK, GpuCompute, type GpuOptions } from '../../src/lib/gpu';
import { diagnosticFft } from '../../src/lib/gpu/diagnostic-fft';
import { fftError, gpuTooSlow, lagError, parityPass, PROBE_CONFIG, PROBE_RATE, stftError } from '../../src/lib/gpu/parity';
import { GpuSelector } from '../../src/lib/gpu/select';
import type { Device } from '../../src/lib/gpu/webgpu';

const signal = () => new AbortController().signal;

function exactFft(size: number) {
  // Closed-form DFT of the two signed impulses at samples 17 and N-23.
  const phase = (k: number, offset: number) => 2 * Math.PI * (k * offset % size) / size;
  return {
    re: Float64Array.from({ length: size }, (_, k) => Math.cos(phase(k, 17)) - 0.375 * Math.cos(phase(k, size - 23))),
    im: Float64Array.from({ length: size }, (_, k) => -Math.sin(phase(k, 17)) + 0.375 * Math.sin(phase(k, size - 23))),
  };
}

function exactStft(): Spectrogram {
  // A rectangular window preserves the bin-centred components and one-sided amplitude scaling.
  const db = new Float32Array(513).fill(-200);
  for (const [bin, amplitude] of [[0, 0.17], [512, 0.11], [13, 0.5], [29, 0.0007], [51, 0.0000055]]) {
    db[bin] = 20 * Math.log10(amplitude);
  }
  return { config: PROBE_CONFIG, frames: 1, bins: 513, frameCentres: new Float64Array([512]), db, sampleRate: PROBE_RATE };
}

const expectedLag: AlignmentResult = {
  method: 'labsound.align.xcorr@1', referenceId: 'ref', candidateId: 'cand',
  coarseLag: 17, fineLag: 17, polarityInverted: true, peakCorrelation: -1,
  sampleRate: PROBE_RATE, lagUncertainty: 0, driftPpm: null, channelsSwapped: false, status: 'aligned-provenance-unknown',
  overlap: { start: 0, end: 384, sampleRate: PROBE_RATE }, confidence: 1, reasonCodes: [], transformations: [],
};

function hardware({ offset = 0, reportedBackend = 'gpu' }: { offset?: number; reportedBackend?: 'cpu' | 'gpu' } = {}) {
  let destroy!: () => void;
  const lost = new Promise<void>((resolve) => { destroy = resolve; });
  const device = { lost, destroy: vi.fn(destroy) } as unknown as Device;
  const mockRun = (options?: GpuOptions) => options?.onMetrics?.({
    backend: reportedBackend, init: 0, compile: 0, alloc: 0, upload: 0, compute: 0, readback: 0, cleanup: 0, cpu: 0, total: 0,
  });
  const reference = new GpuCompute();
  const compute = {
    fftRealBatch: vi.fn<GpuCompute['fftRealBatch']>(),
    fftReal: vi.fn<GpuCompute['fftReal']>(async (input, options) => {
      if (options?.backend === 'cpu') return reference.fftReal(input, options);
      mockRun(options);
      const result = exactFft(input.length);
      result.re[0] += offset;
      return result;
    }),
    stft: vi.fn<GpuCompute['stft']>(async (input, rate, config, options) => {
      if (options?.backend === 'cpu') return reference.stft(input, rate, config, options);
      mockRun(options);
      return exactStft();
    }),
    estimateLag: vi.fn<GpuCompute['estimateLag']>(async (ref, cand, rate, options) => {
      if (options?.backend === 'cpu') return reference.estimateLag(ref, cand, rate, options);
      mockRun(options);
      return expectedLag;
    }),
    dispose: vi.fn(),
  };
  return { adapter: { kind: 'hardware' as const, limitsMeetRequirements: true }, device, compute };
}

afterEach(() => vi.unstubAllGlobals());

describe('session WebGPU selection', () => {
  it('probes an absent adapter once and stays on CPU', async () => {
    const requestAdapter = vi.fn(async () => null);
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', { gpu: { requestAdapter } });
    const selector = new GpuSelector();
    expect(await selector.select('auto', AUTO_WORK, signal())).toMatchObject({ backend: 'cpu', reason: 'unavailable' });
    expect(await selector.select('auto', AUTO_WORK, signal())).toMatchObject({ backend: 'cpu' });
    expect(requestAdapter).toHaveBeenCalledOnce();
  });

  it.each([
    { isFallbackAdapter: true, description: 'GPU' },
    { isFallbackAdapter: false, architecture: 'SwiftShader', device: 'private-id' },
    { isFallbackAdapter: false, description: 'Microsoft Basic Render Driver' },
  ])('refuses software before device creation or submission (%j)', async (info) => {
    const requestDevice = vi.fn();
    const requestAdapter = vi.fn(async () => ({ info, requestDevice }));
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', { gpu: { requestAdapter } });
    const selector = new GpuSelector();
    const verdict = await selector.select('auto', AUTO_WORK, signal());
    expect(verdict).toMatchObject({ backend: 'cpu', reason: 'software', adapter: { kind: 'software' }, shaderExecuted: false });
    expect(JSON.stringify(verdict)).not.toContain('private-id');
    expect(await selector.select('auto', AUTO_WORK, signal())).toBe(verdict);
    expect(await new GpuCompute().gpuAvailable()).toBe(false);
    expect(requestAdapter).toHaveBeenCalledTimes(2);
    expect(requestDevice).not.toHaveBeenCalled();
  });

  it('refuses an adapter below the compute limits before requesting a device', async () => {
    const requestDevice = vi.fn();
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', { gpu: { requestAdapter: async () => ({
      info: { isFallbackAdapter: false }, limits: { maxBufferSize: 64, maxStorageBufferBindingSize: 64 }, requestDevice,
    }) } });
    expect(await new GpuSelector().select('auto', AUTO_WORK, signal()))
      .toMatchObject({ backend: 'cpu', reason: 'limits' });
    expect(requestDevice).not.toHaveBeenCalled();
  });

  it('respects threshold and CPU override, then shares one passing hardware probe', async () => {
    const device = hardware();
    const open = vi.fn(async () => device);
    const selector = new GpuSelector(open);
    try {
      expect(await selector.select('cpu', Infinity, signal())).toMatchObject({ backend: 'cpu', reason: 'disabled' });
      expect(await selector.select('auto', AUTO_WORK - 1, signal())).toMatchObject({ backend: 'cpu', reason: 'small-workload' });
      expect(open).not.toHaveBeenCalled();
      const [a, b] = await Promise.all([
        selector.select('auto', AUTO_WORK, signal()), selector.select('auto', AUTO_WORK, signal()),
      ]);
      expect(a).toMatchObject({ backend: 'gpu', reason: 'verified', shaderExecuted: true });
      expect(b).toBe(a);
      expect(open).toHaveBeenCalledOnce();
      expect(device.compute.fftReal).toHaveBeenCalledTimes(2);
      expect(device.compute.stft).toHaveBeenCalledTimes(5); // 2 parity + 3 speed (CPU once, GPU best of two)
      expect(device.compute.estimateLag).toHaveBeenCalledTimes(2);
    } finally { selector.dispose(); }
  });

  it.each([{ offset: 1e-3 }, { reportedBackend: 'cpu' as const }])('rejects failed or CPU-masquerading parity (%j)', async (options) => {
    const device = hardware(options);
    const selector = new GpuSelector(async () => device);
    const evidence = await selector.select('auto', AUTO_WORK, signal());
    expect(evidence).toMatchObject({ backend: 'cpu', reason: 'parity-failed', shaderExecuted: true });
    expect(await selector.withGpu(signal(), async () => 'GPU pixels')).toBeNull();
    expect(device.device.destroy).toHaveBeenCalledOnce();
  });

  it('keeps the CPU when a parity-verified GPU is slower than the CPU', async () => {
    const device = hardware();
    const speed = vi.fn(async () => ({ cpuMs: 4.7, gpuMs: 99.6 })); // Firefox 159 on an Intel Arc 130V
    const selector = new GpuSelector(async () => device, undefined, undefined, false, speed);
    const evidence = await selector.select('auto', AUTO_WORK, signal());
    expect(evidence).toMatchObject({ backend: 'cpu', reason: 'slower', shaderExecuted: true, speed: { cpuMs: 4.7, gpuMs: 99.6 } });
    expect(evidence.parity).not.toBeNull();
    expect(await selector.withGpu(signal(), async () => 'GPU pixels')).toBeNull();
    expect(device.device.destroy).toHaveBeenCalledOnce();
  });

  it.each([
    [{ cpuMs: 4.7, gpuMs: 3.7 }, false], [{ cpuMs: 10, gpuMs: 34 }, false], [{ cpuMs: 0.1, gpuMs: 19 }, false],
    [{ cpuMs: 10, gpuMs: 36 }, true], [{ cpuMs: 4.7, gpuMs: 99.6 }, true],
  ])('speed rule %j → too slow %s', (speed, slow) => {
    expect(gpuTooSlow(speed)).toBe(slow);
  });

  it('falls back during device loss and validates at most one recovery device', async () => {
    const open = vi.fn(async () => hardware());
    const selector = new GpuSelector(open);
    try {
      await selector.select('auto', AUTO_WORK, signal());
      const active = selector.withGpu(signal(), () => new Promise(() => {}));
      expect(await selector.simulateDeviceLoss(signal())).toBe(true);
      await expect(active).resolves.toBeNull();
      expect(selector.evidence).toMatchObject({ backend: 'cpu', reason: 'device-lost' });
      expect(await selector.select('auto', AUTO_WORK, signal())).toMatchObject({ backend: 'gpu', reason: 'verified' });
      expect(await selector.simulateDeviceLoss(signal())).toBe(true);
      expect(await selector.select('auto', AUTO_WORK, signal())).toMatchObject({ backend: 'cpu', reason: 'device-lost' });
      expect(open).toHaveBeenCalledTimes(2);
    } finally { selector.dispose(); }
  });

  it('cancels in-flight parity and permits a later request to verify', async () => {
    const device = hardware();
    let start!: () => void;
    const started = new Promise<void>((resolve) => { start = resolve; });
    const cancelled = vi.fn();
    device.compute.fftReal.mockImplementationOnce(async (_input, options) => {
      options?.signal?.addEventListener('abort', cancelled);
      start();
      return new Promise(() => {});
    });
    const open = vi.fn(async () => hardware()).mockResolvedValueOnce(device);
    const selector = new GpuSelector(open);
    const controller = new AbortController();
    try {
      const selection = selector.select('auto', AUTO_WORK, controller.signal);
      await started;
      controller.abort();
      await expect(selection).rejects.toMatchObject({ name: 'AbortError' });
      expect(cancelled).toHaveBeenCalledOnce();
      expect(device.device.destroy).toHaveBeenCalledOnce();
      expect(await selector.select('auto', AUTO_WORK, signal())).toMatchObject({ backend: 'gpu' });
    } finally { selector.dispose(); }
  });

  it('bounds a stalled probe and caches the timeout', async () => {
    const open = vi.fn(() => new Promise<never>(() => {}));
    const selector = new GpuSelector(open, undefined, 10);
    const evidence = await selector.select('auto', AUTO_WORK, signal());
    expect(evidence).toMatchObject({ backend: 'cpu', reason: 'timeout' });
    expect(await selector.select('auto', AUTO_WORK, signal())).toBe(evidence);
    expect(open).toHaveBeenCalledOnce();
  });
});

describe('GPU parity error bounds', () => {
  it('measures complex FFT errors relative to the independent peak and rejects nonfinite values', () => {
    const reference = { re: new Float64Array([2, 0]), im: new Float64Array([0, 0]) };
    const actual = { re: reference.re.slice(), im: new Float64Array([0, 3e-6]) };
    expect(fftError(actual, reference)).toBe(1.5e-6);
    actual.im[0] = NaN;
    expect(fftError(actual, reference)).toBeNull();
  });

  it('uses linear power with strong, quiet and floor bands and signed lag checks', () => {
    const reference = exactStft();
    const actual = { ...reference, db: new Float32Array(reference.db) };
    // Bin 51 is about 99 dB below the peak, within the quiet band.
    actual.db[51] += 10 * Math.log10(1.01);
    const fft = 1.5e-6;
    const lag = lagError(expectedLag, expectedLag);
    const passing = stftError(actual, reference);
    expect(passing?.quiet).toBeCloseTo(0.01, 5);
    expect(parityPass({ fft, stft: passing, lag })).toBe(true);
    actual.db[51] = reference.db[51] + 10 * Math.log10(1.03);
    const failing = stftError(actual, reference);
    expect(failing?.quiet).toBeCloseTo(0.03, 5);
    expect(parityPass({ fft, stft: failing, lag })).toBe(false);
    actual.db[51] = reference.db[51];
    actual.db[36] = -116;
    expect(stftError(actual, reference)?.floor).toBeGreaterThan(2e-12);
    expect(parityPass({ fft, stft: passing, lag: lagError({ ...expectedLag, coarseLag: -17 }, expectedLag) })).toBe(false);
  });
});

it.each([32768, 65536])('merges batched FFTs into the closed-form %i-point spectrum', async (size) => {
  const input = new Float32Array(size);
  const impulses = [[0, 0.5], [17, 1], [size - 22, -0.375]] as const;
  for (const [at, amplitude] of impulses) input[at] = amplitude;

  const block = 16384, radix = size / block;
  const compute = {
    fftReal: vi.fn<GpuCompute['fftReal']>(),
    fftRealBatch: vi.fn<GpuCompute['fftRealBatch']>(async (packed, fftSize) => {
      expect(fftSize).toBe(block);
      expect(packed.length).toBe(size);
      const re = new Float64Array(size), im = new Float64Array(size);
      for (const [at, amplitude] of impulses) {
        const offset = at % radix * block;
        const sample = Math.floor(at / radix);
        expect(packed[offset + sample]).toBe(amplitude);
        for (let k = 0; k < block; k++) {
          const phase = -2 * Math.PI * (sample * k % block) / block;
          re[offset + k] += amplitude * Math.cos(phase);
          im[offset + k] += amplitude * Math.sin(phase);
        }
      }
      return { re, im };
    }),
  };
  const actual = await diagnosticFft(compute, input, { backend: 'gpu' });
  let error = 0;
  for (let k = 0; k < size; k++) {
    let re = 0, im = 0;
    for (const [at, amplitude] of impulses) {
      const phase = -2 * Math.PI * (at * k % size) / size;
      re += amplitude * Math.cos(phase);
      im += amplitude * Math.sin(phase);
    }
    error = Math.max(error, Math.hypot(actual.re[k] - re, actual.im[k] - im));
  }
  expect(error).toBeLessThan(1e-12);
  expect(compute.fftRealBatch).toHaveBeenCalledOnce();
  expect(compute.fftReal).not.toHaveBeenCalled();
});
