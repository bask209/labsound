import { expect, test, type Page } from '@playwright/test';
import type { AnalysisConfig } from '../../src/contracts/index.ts';
import type { GpuMetrics } from '../../src/lib/gpu/index.ts';
import type { BrowserGpu } from '../../src/lib/gpu/webgpu.ts';
import { gpuAssets, gpuLaunchArgs, gpuOrigin, routeGpuAssets } from '../../scripts/bench-gpu.mjs';

type Api = typeof import('../../src/lib/gpu/index.ts') & {
  kernels: string;
  GpuWorker: typeof import('../../src/lib/gpu/worker.ts').GpuWorker;
  cpuFftReal: typeof import('../../src/lib/dsp/fft.ts').fftReal;
  cpuStft: typeof import('../../src/lib/dsp/stft.ts').stft;
  cpuEstimateLag: typeof import('../../src/lib/alignment/xcorr.ts').estimateLag;
};
const modulePath = '/gpu-api.js';
let assets: Map<string, string>;
let adapterLimitation: string | null | undefined;

test.use({ launchOptions: { args: gpuLaunchArgs } });
test.beforeAll(async () => { assets = await gpuAssets(); });
test.beforeEach(async ({ context, page }) => {
  await routeGpuAssets(context, assets);
  await page.goto(gpuOrigin);
});

function skipUnavailable(reason: string | null) {
  if (process.env.LABSOUND_GPU_HARDWARE === '1') expect(reason, 'Required hardware WebGPU runner').toBeNull();
  test.skip(reason !== null, reason ?? '');
}

async function requireAdapter(page: Page) {
  if (adapterLimitation === undefined) {
    adapterLimitation = await page.evaluate(async () => {
      const gpu = (navigator as unknown as { gpu?: BrowserGpu }).gpu;
      if (!gpu) return 'Browser has no WebGPU API';
      const adapter = await gpu.requestAdapter();
      if (!adapter) return 'Browser returned no WebGPU adapter';
      const { vendor, architecture, device, description, isFallbackAdapter } = adapter.info ?? {};
      const label = [vendor, architecture, device, description].join(' ');
      if (isFallbackAdapter || adapter.isFallbackAdapter ||
          /swiftshader|llvmpipe|lavapipe|softpipe|software|\bwarp\b|basic render/i.test(label)) {
        return 'Browser returned a software WebGPU adapter';
      }
      const actual = await adapter.requestDevice();
      try {
        const limits = actual.limits;
        if (limits.maxBufferSize < 16384 * 8 || limits.maxStorageBufferBindingSize < 16384 * 8 ||
            limits.maxComputeInvocationsPerWorkgroup < 128 || limits.maxComputeWorkgroupSizeX < 128 ||
            limits.maxComputeWorkgroupStorageSize < 256 * 8 || limits.maxComputeWorkgroupsPerDimension < 128) {
          return 'Browser WebGPU device lacks the limits for a 16384-point FFT';
        }
        return null;
      } finally {
        actual.destroy();
      }
    });
  }
  skipUnavailable(adapterLimitation);
  const available = await page.evaluate(async (url) => {
    const { gpuAvailable, disposeGpu } = await import(url) as Api;
    try { return await gpuAvailable(); } finally { disposeGpu(); }
  }, modulePath);
  expect(available, 'LabSound WebGPU probe on an independently supported adapter').toBe(true);
}

test('Chromium compiles the actual WGSL entry points', async ({ page }) => {
  const compiled = await page.evaluate(async (url) => {
    const { kernels } = await import(url) as Api;
    const adapter = await (navigator as Navigator & { gpu?: BrowserGpu }).gpu?.requestAdapter();
    if (!adapter) return undefined;
    const device = await adapter.requestDevice();
    try {
      const module = device.createShaderModule({ code: kernels });
      const entries = ['initial', 'stage', 'spectrum', 'cross', 'correlation'];
      await Promise.all(entries.map((entryPoint) =>
        device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } })));
      return entries.length;
    } finally { device.destroy(); }
  }, modulePath);
  skipUnavailable(compiled === undefined ? 'Browser returned no WebGPU adapter for WGSL compilation' : null);
  expect(compiled).toBe(5);
});

test('batched FFT matches analytical spectra and CPU across 256 to 16384', async ({ page }) => {
  await requireAdapter(page);
  const result = await page.evaluate(async (url) => {
    const { GpuWorker, cpuFftReal } = await import(url) as Api;
    const worker = new GpuWorker();
    const errors: Array<{ n: number; backend?: string; fallback?: string; analytical: number; parity: number }> = [];
    try {
      for (let n = 256; n <= 16384; n *= 2) {
        const x = new Float32Array(2 * n);
        x[17] = 1;
        for (let i = 0; i < n; i++) x[n + i] = 0.4 * Math.sin(2 * Math.PI * ((13 * i) % n) / n);
        let metrics: GpuMetrics | undefined;
        const transformed = await worker.fftRealBatch(x, n, { backend: 'gpu', onMetrics: (m) => { metrics = m; } });
        let analytical = 0;
        let parity = 0;
        for (let batch = 0; batch < 2; batch++) {
          const cpu = cpuFftReal(x.subarray(batch * n, (batch + 1) * n));
          for (let k = 0; k < n; k++) {
            const at = batch * n + k;
            const scale = batch === 0 ? 1 : 0.2 * n;
            const phase = 2 * Math.PI * ((17 * k) % n) / n;
            const exactReal = batch === 0 ? Math.cos(phase) : 0;
            const exactImag = batch === 0 ? -Math.sin(phase) : k === 13 ? -scale : k === n - 13 ? scale : 0;
            analytical = Math.max(analytical,
              Math.hypot(transformed.re[at] - exactReal, transformed.im[at] - exactImag) / scale);
            parity = Math.max(parity,
              Math.hypot(transformed.re[at] - cpu.re[k], transformed.im[at] - cpu.im[k]) / scale);
          }
        }
        errors.push({ n, backend: metrics?.backend, fallback: metrics?.fallback, analytical, parity });
      }
      return errors;
    } finally { worker.dispose(); }
  }, modulePath);
  for (const entry of result) {
    expect(entry.backend, JSON.stringify(entry)).toBe('gpu');
    expect(entry.analytical, JSON.stringify(entry)).toBeLessThanOrEqual(2e-6);
    expect(entry.parity, JSON.stringify(entry)).toBeLessThanOrEqual(2e-6);
  }
});

test('tiled STFT matches direct DFT and CPU for windowing, centering and scaling', async ({ page }) => {
  await requireAdapter(page);
  const results = await page.evaluate(async (url) => {
    const { GpuWorker, cpuStft } = await import(url) as Api;
    const worker = new GpuWorker();
    const n = 1024;
    const rate = 48000;
    const x = Float32Array.from({ length: 340 * 128 }, (_, i) => {
      const p = 2 * Math.PI * (i % n) / n;
      return 0.17 + 0.11 * (-1) ** i + 0.5 * Math.cos(13 * p) + 0.0007 * Math.sin(29 * p)
        + 0.0000055 * Math.cos(51 * p) + 0.000003 * Math.sin(67 * p);
    });
    const configs: AnalysisConfig[] = [
      { fftSize: n, hopSize: 128, window: 'hann', scaling: 'psd', center: true, dbFloor: -200 },
      { fftSize: n, hopSize: n, window: 'rectangular', scaling: 'amplitude', center: false, dbFloor: -200 },
    ];
    try {
      const errors = [];
      for (const cfg of configs) {
        let metrics: GpuMetrics | undefined;
        const gpu = await worker.stft(x, rate, cfg, { backend: 'gpu', onMetrics: (m) => { metrics = m; } });
        const cpu = cpuStft(x, rate, cfg);
        const expectedFrames = 1 + Math.floor((x.length - (cfg.center ? 0 : n)) / cfg.hopSize);
        const centresMatch = gpu.frameCentres.every((at, f) => at === f * cfg.hopSize + (cfg.center ? 0 : n / 2));
        const worst = [0, 0, 0];
        const direct = [0, 0, 0];
        function accumulate(output: number[], value: number, expected: number, maximum: number) {
          const relative = expected / maximum;
          const diff = Math.abs(value - expected);
          const band = relative > 1e-6 ? 0 : relative >= 1e-10 ? 1 : 2;
          output[band] = Math.max(output[band], diff / (band === 2 ? maximum : expected));
        }
        for (let f = 0; f < cpu.frames; f++) {
          const at = f * gpu.bins;
          const maximum = 10 ** (Math.max(...cpu.db.subarray(at, at + cpu.bins)) / 10);
          for (let k = 0; k < gpu.bins; k++) {
            accumulate(worst, 10 ** (gpu.db[at + k] / 10), 10 ** (cpu.db[at + k] / 10), maximum);
          }
          if (![0, 10, 255, cpu.frames - 1].includes(f)) continue;
          const start = f * cfg.hopSize - (cfg.center ? n / 2 : 0);
          for (const k of [0, 12, 13, 29, 51, 67, 73, n / 2]) {
            let re = 0;
            let im = 0;
            let sum = 0;
            let energy = 0;
            for (let i = 0; i < n; i++) {
              const window = cfg.window === 'hann' ? 0.5 - 0.5 * Math.cos(2 * Math.PI * i / n) : 1;
              const sample = (x[start + i] ?? 0) * window;
              const phase = 2 * Math.PI * ((k * i) % n) / n;
              re += sample * Math.cos(phase);
              im -= sample * Math.sin(phase);
              sum += window;
              energy += window * window;
            }
            const m = k === 0 || k === n / 2 ? 1 : 2;
            const power = (re * re + im * im) * (cfg.scaling === 'amplitude' ? (m / sum) ** 2 : m / (rate * energy));
            accumulate(direct, 10 ** (gpu.db[at + k] / 10), power, maximum);
          }
        }
        errors.push({ config: cfg.window, backend: metrics?.backend, fallback: metrics?.fallback, worst, direct,
          geometry: gpu.frames === expectedFrames && gpu.bins === n / 2 + 1 && centresMatch });
      }
      return errors;
    } finally { worker.dispose(); }
  }, modulePath);
  for (const result of results) {
    expect(result.backend, JSON.stringify(result)).toBe('gpu');
    expect(result.geometry).toBe(true);
    for (const errors of [result.worst, result.direct]) {
      expect(errors[0], JSON.stringify(result)).toBeLessThanOrEqual(1e-4);
      expect(errors[1], JSON.stringify(result)).toBeLessThanOrEqual(2e-2);
      expect(errors[2], JSON.stringify(result)).toBeLessThanOrEqual(2e-12);
    }
  }
});

test('linear cross-correlation preserves lag, polarity and overlap across tiles', async ({ page }) => {
  await requireAdapter(page);
  const results = await page.evaluate(async (url) => {
    const { GpuWorker, cpuEstimateLag } = await import(url) as Api;
    const worker = new GpuWorker();
    try {
      let state = 792;
      const output = [];
      for (const [length, shift] of [[2048, 19], [36900, -73], [41013, 201]]) {
        const ref = Float32Array.from({ length }, () => {
          state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
          return ((state >>> 22) - 512) / 1024;
        });
        const cand = Float32Array.from({ length: length + 37 }, (_, i) => 0.125 - 0.75 * (ref[i - shift] ?? 0));
        let metrics: GpuMetrics | undefined;
        const opts = { maxLagSamples: 237 };
        const gpu = await worker.estimateLag(ref, cand, 48000, { ...opts, backend: 'gpu', onMetrics: (m) => { metrics = m; } });
        const cpu = cpuEstimateLag(ref, cand, 48000, opts);
        output.push({ shift, gpu, cpu, backend: metrics?.backend, fallback: metrics?.fallback, length });
      }
      return output;
    } finally { worker.dispose(); }
  }, modulePath);
  for (const { gpu, cpu, shift, length, backend, fallback } of results) {
    expect(backend, fallback).toBe('gpu');
    expect(gpu.coarseLag).toBe(shift);
    expect(gpu.fineLag).toBeCloseTo(shift, 8);
    expect(gpu.peakCorrelation).toBeCloseTo(-1, 7);
    expect(gpu.polarityInverted).toBe(true);
    expect(gpu.overlap).toEqual({ start: Math.max(0, -shift), end: Math.min(length, length + 37 - shift), sampleRate: 48000 });
    expect(gpu.fineLag).toBeCloseTo(cpu.fineLag, 7);
    expect(gpu.peakCorrelation).toBeCloseTo(cpu.peakCorrelation, 7);
    expect(gpu.status).toBe(cpu.status);
    expect(gpu.confidence).toBeCloseTo(cpu.confidence, 5);
  }
});

test('losing the device allows the next request to acquire a fresh one', async ({ page }) => {
  await requireAdapter(page);
  const result = await page.evaluate(async (url) => {
    const { GpuCompute } = await import(url) as Api;
    type Device = { destroy(): void; lost: Promise<unknown> };
    const adapter = (globalThis as unknown as { GPUAdapter: { prototype: { requestDevice: () => Promise<Device> } } }).GPUAdapter;
    const original = adapter.prototype.requestDevice;
    const devices: Device[] = [];
    adapter.prototype.requestDevice = async function () {
      const device = await original.call(this);
      devices.push(device);
      return device;
    };
    const engine = new GpuCompute();
    try {
      const signal = new Float32Array(256);
      signal[0] = 1;
      const backends: string[] = [];
      const options = { backend: 'gpu' as const, onMetrics: (m: GpuMetrics) => backends.push(m.fallback ?? m.backend) };
      await engine.fftReal(signal, options);
      const originalDevice = devices[0];
      originalDevice.destroy();
      await originalDevice.lost;
      const recovered = await engine.fftReal(signal, options);
      return { devices: devices.length, backends, dc: recovered.re[0] };
    } finally {
      adapter.prototype.requestDevice = original;
      engine.dispose();
    }
  }, modulePath);
  expect(result).toEqual({ devices: 2, backends: ['gpu', 'gpu'], dc: 1 });
});

test('the worker cancels active CPU work and handles the next request', async ({ page }) => {
  const result = await page.evaluate(async (url) => {
    const { GpuWorker } = await import(url) as Api;
    const controller = new AbortController();
    let spawns = 0;
    const worker = new GpuWorker({
      workerFactory: () => {
        spawns++;
        const thread = new Worker('/workers/gpu.worker.ts', { type: 'module' });
        const send = thread.postMessage.bind(thread);
        thread.postMessage = (message: unknown) => {
          send(message);
          if (spawns === 1) setTimeout(() => controller.abort(), 0);
        };
        return thread;
      },
    });
    try {
      const x = new Float32Array(2 ** 20);
      const reason = await worker.fftRealBatch(x, 2048, { backend: 'cpu', signal: controller.signal })
        .then(() => 'unexpected success', (error) => error.name);
      const impulse = new Float32Array(256);
      impulse[0] = 1;
      const next = await worker.fftReal(impulse, { backend: 'cpu' });
      return { reason, spawns, dc: next.re[0], inputBytes: x.byteLength };
    } finally { worker.dispose(); }
  }, modulePath);
  expect(result).toEqual({ reason: 'AbortError', spawns: 2, dc: 1, inputBytes: 4194304 });
});
