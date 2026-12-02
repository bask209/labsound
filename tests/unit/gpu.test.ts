import { describe, expect, it, vi } from 'vitest';
import { LabSoundError, type AnalysisConfig } from '../../src/contracts/index.ts';
import { correlationPlan, gpuEstimateLag, lagRange } from '../../src/lib/gpu/alignment.ts';
import { type GpuMetrics, GpuCompute } from '../../src/lib/gpu/index.ts';
import { GpuWorker } from '../../src/lib/gpu/worker.ts';

function mockDevice() {
  let lose!: () => void;
  const lost = new Promise<void>((resolve) => { lose = resolve; });
  const pass = { setPipeline() {}, dispatchWorkgroups() {}, end() {} };
  return {
    lost,
    destroy: vi.fn(lose),
    limits: {
      maxBufferSize: 2 ** 26, maxStorageBufferBindingSize: 2 ** 26, maxComputeWorkgroupsPerDimension: 65535,
      maxComputeInvocationsPerWorkgroup: 256, maxComputeWorkgroupSizeX: 256, maxComputeWorkgroupStorageSize: 16384,
    },
    createShaderModule() {}, createComputePipelineAsync: async () => ({}),
    createCommandEncoder: () => ({ beginComputePass: () => pass, finish: () => ({}) }),
    queue: { submit() {}, onSubmittedWorkDone: async () => undefined },
  };
}

describe('GPU compute CPU fallback', () => {
  const engine = new GpuCompute();
  const rect: AnalysisConfig = {
    fftSize: 8, hopSize: 4, window: 'rectangular', scaling: 'amplitude', center: true, dbFloor: -180,
  };

  it('detects the absence of a secure adapter and preserves FFT signs, scale and input', async () => {
    expect(await engine.gpuAvailable()).toBe(false);
    const n = 256;
    const samples = Float64Array.from({ length: 2 * n }, (_, i) =>
      i < n ? Math.sin(2 * Math.PI * ((11 * i) % n) / n) : Number(i === n + 3));
    const input = samples.slice();
    let backend;
    const { re, im } = await engine.fftRealBatch(samples, n, {
      backend: 'gpu', onMetrics: (metrics) => { backend = metrics.backend; },
    });
    expect(backend).toBe('cpu');
    expect(im[11]).toBeCloseTo(-n / 2, 12);
    expect(im[n - 11]).toBeCloseTo(n / 2, 12);
    expect(re[11]).toBeCloseTo(0, 12);
    expect(re[n + 11]).toBeCloseTo(Math.cos(2 * Math.PI * 3 * 11 / n), 13);
    expect(im[n + 11]).toBeCloseTo(-Math.sin(2 * Math.PI * 3 * 11 / n), 13);
    expect(samples).toEqual(input);
  });

  it('preserves centered frames, edges, floor and PSD units on fallback', async () => {
    const rate = 80;
    const x = new Float32Array(8).fill(1);
    const centered = await engine.stft(x, rate, rect, { backend: 'gpu' });
    expect(Array.from(centered.frameCentres)).toEqual([0, 4, 8]);
    expect(centered.db[0]).toBeCloseTo(20 * Math.log10(0.5), 5);
    expect(centered.db[centered.bins]).toEqual(0);
    expect(centered.db[centered.bins + 1]).toEqual(rect.dbFloor);
    expect(centered.db[2 * centered.bins]).toEqual(centered.db[0]);

    const alternating = Float32Array.from({ length: 8 }, (_, i) => (-1) ** i);
    const psd = await engine.stft(alternating, rate, { ...rect, center: false, scaling: 'psd' });
    expect(Array.from(psd.frameCentres)).toEqual([4]);
    expect(psd.db[4]).toBeCloseTo(10 * Math.log10(8 / rate), 6);
    expect(psd.db[0]).toEqual(rect.dbFloor);
    expect((await engine.stft(x.subarray(0, 7), rate, { ...rect, center: false })).frames).toBe(0);
    const empty = await engine.stft(new Float32Array(0), rate, rect);
    expect(empty.frames).toBe(1);
    expect(Array.from(empty.db)).toEqual(Array(5).fill(rect.dbFloor));
  });

  it('returns the signed Pearson lag of a known affine copy', async () => {
    const ref = Float32Array.from({ length: 384 }, (_, i) => ((i * i * 29 + i * 31) % 251 - 125) / 128);
    const lag = 17;
    const cand = new Float32Array(ref.length + lag);
    cand.fill(0.25);
    cand.set(ref.map((sample) => 0.25 - 0.5 * sample), lag);
    const result = await engine.estimateLag(ref, cand, 48000, { backend: 'gpu', maxLagSamples: 30 });
    expect(result.coarseLag).toBe(lag);
    expect(result.fineLag).toBe(lag);
    expect(result.peakCorrelation).toBeCloseTo(-1, 12);
    expect(result.polarityInverted).toBe(true);
    expect(result.overlap).toEqual({ start: 0, end: ref.length, sampleRate: 48000 });
  });

  it('shares concurrent probes and retries after a null adapter and an initialization error', async () => {
    const requestDevice = vi.fn(async () => mockDevice())
      .mockRejectedValueOnce(new Error('Temporary initialization failure'));
    const requestAdapter = vi.fn<() => Promise<{ requestDevice: typeof requestDevice } | null>>()
      .mockResolvedValueOnce(null).mockResolvedValue({ requestDevice });
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', { gpu: { requestAdapter } });
    const compute = new GpuCompute();
    try {
      expect(await Promise.all([compute.gpuAvailable(), compute.gpuAvailable()])).toEqual([false, false]);
      expect(requestAdapter).toHaveBeenCalledTimes(1);
      expect(await compute.gpuAvailable()).toBe(false);
      expect(requestAdapter).toHaveBeenCalledTimes(2);
      expect(await Promise.all([compute.gpuAvailable(), compute.gpuAvailable()])).toEqual([true, true]);
      expect(await compute.gpuAvailable()).toBe(true);
      expect(requestAdapter).toHaveBeenCalledTimes(3);
      expect(requestDevice).toHaveBeenCalledTimes(2);
    } finally {
      compute.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('forgets a lost device and explicitly disposes of each acquired session', async () => {
    const devices: ReturnType<typeof mockDevice>[] = [];
    const requestDevice = vi.fn(async () => {
      const device = mockDevice();
      devices.push(device);
      return device;
    });
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', { gpu: { requestAdapter: async () => ({ requestDevice }) } });
    const compute = new GpuCompute();
    try {
      expect(await compute.gpuAvailable()).toBe(true);
      expect(requestDevice).toHaveBeenCalledTimes(1);
      devices[0].destroy();
      await devices[0].lost;
      expect(await compute.gpuAvailable()).toBe(true);
      expect(requestDevice).toHaveBeenCalledTimes(2);
      compute.dispose();
      await devices[1].lost;
      expect(devices[1].destroy).toHaveBeenCalledOnce();
      expect(await compute.gpuAvailable()).toBe(true);
      expect(requestDevice).toHaveBeenCalledTimes(3);
    } finally {
      compute.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('rejects invalid shapes and cancellation before and during a CPU batch', async () => {
    await expect(engine.fftRealBatch(new Float32Array(257), 256)).rejects.toThrow(/partial transform/);
    await expect(engine.stft(new Float32Array(), 0, rect)).rejects.toThrow(/sample rate/);
    await expect(engine.estimateLag(new Float32Array(), new Float32Array(), 80, { maxLagSamples: -1 }))
      .rejects.toThrow(/maximum lag/);
    const controller = new AbortController();
    const input = new Float32Array(128 * 2048);
    const result = engine.fftRealBatch(input, 2048, { backend: 'cpu', signal: controller.signal });
    setTimeout(() => controller.abort(), 0);
    await expect(result).rejects.toHaveProperty('name', 'AbortError');
    await expect(engine.fftReal(input, { signal: controller.signal })).rejects.toHaveProperty('name', 'AbortError');
  });

  it('rejects oversized STFT output before allocating or selecting a backend and gives a usable hop', async () => {
    const requestAdapter = vi.fn(async () => null);
    vi.stubGlobal('isSecureContext', true);
    vi.stubGlobal('navigator', { deviceMemory: 1 / 32, gpu: { requestAdapter } }); // 4 MiB budget
    const input = new Float32Array(131072);
    const config = { ...rect, fftSize: 16384, hopSize: 1 };
    const compute = new GpuCompute();
    const workerFactory = vi.fn(() => { throw new Error('Unexpected worker creation'); });
    const worker = new GpuWorker({ workerFactory });
    const options = { backend: 'gpu' } as const;
    const Float32 = Float32Array;
    const allocate = vi.fn();
    vi.stubGlobal('Float32Array', new Proxy(Float32, {
      construct(target, args, newTarget) {
        allocate(args[0]);
        if (args[0] > 2 ** 20) throw new Error('Unexpected large array allocation');
        return Reflect.construct(target, args, newTarget);
      },
    }));
    try {
      const failure = await compute.stft(input, 48000, config, options).catch((error: unknown) => error);
      expect(failure).toBeInstanceOf(LabSoundError);
      expect(failure).toMatchObject({ code: 'E_TOO_LARGE', params: { minHopSize: 32769 } });
      await expect(worker.stft(input, 48000, config, options)).rejects.toMatchObject({ code: 'E_TOO_LARGE' });
      expect(allocate).not.toHaveBeenCalled();
      expect(requestAdapter).not.toHaveBeenCalled();
      expect(workerFactory).not.toHaveBeenCalled();

      // Four frames fit at this budget, including the packed tile and readback.
      const admitted = await compute.stft(input, 48000, { ...config, hopSize: 32769 }, options);
      expect(admitted.frameCentres).toEqual(new Float64Array([0, 32769, 65538, 98307]));
      expect(admitted.db.length).toBe(4 * 8193);
    } finally {
      worker.dispose();
      compute.dispose();
      vi.unstubAllGlobals();
    }
  });

  it('budgets a worker clone of the full backing buffer even for a short input view', async () => {
    vi.stubGlobal('navigator', { deviceMemory: 1 / 32 });
    const input = new Float32Array(new ArrayBuffer(3 * 2 ** 20), 0, 8);
    const workerFactory = vi.fn(() => { throw new Error('Unexpected worker creation'); });
    const worker = new GpuWorker({ workerFactory });
    try {
      expect((await engine.stft(input, 8, rect, { backend: 'cpu' })).frames).toBe(3);
      await expect(worker.stft(input, 8, rect, { backend: 'cpu' })).rejects.toMatchObject({
        code: 'E_TOO_LARGE', params: { maxInputFrames: 8, maxDurationSeconds: 1 },
      });
      expect(workerFactory).not.toHaveBeenCalled();
    } finally {
      worker.dispose();
      vi.unstubAllGlobals();
    }
  });
});


it('tiles long alignment inputs and scores the overlap using independent direct dot products', async () => {
  let state = 42;
  const ref = Float32Array.from({ length: 17800 }, () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return ((state >>> 24) - 128) / 256;
  });
  for (const shift of [-13, 19]) {
    const cand = Float32Array.from({ length: 17643 }, (_, i) => 0.25 - 0.5 * (ref[i - shift] ?? 0));
    const range = lagRange(ref, cand, 48000, 31);
    const plan = correlationPlan(ref, cand, range)!;
    expect(plan.tiles).toBe(3);
    const metrics: GpuMetrics = {
      backend: 'cpu', init: 0, compile: 0, alloc: 0, upload: 0, compute: 0, readback: 0, cleanup: 0, cpu: 0, total: 0,
    };
    // Exercise only the host's tile packing and adjudication here. The oracle
    // sums overlapping time-domain samples without FFT or circular wraparound.
    const transform = vi.fn(async (n, input, operation) => {
      const dots = new Float32Array(operation.count * 2);
      for (let i = 0; i < operation.count; i++) {
        const lag = operation.first + i;
        let sum = 0;
        for (let j = Math.max(0, -lag); j < Math.min(n, n - lag); j++) {
          sum += input[2 * j] * input[2 * (j + lag) + 1];
        }
        dots[2 * i] = sum;
      }
      return dots;
    });
    const result = await gpuEstimateLag({ transform }, ref, cand, 48000, range, plan, metrics);
    expect(transform).toHaveBeenCalledTimes(3);
    expect(result.fineLag).toBe(shift);
    expect(result.peakCorrelation).toBeCloseTo(-1, 12);
    expect(result.overlap).toEqual({ start: Math.max(0, -shift), end: cand.length - shift, sampleRate: 48000 });
  }
});
