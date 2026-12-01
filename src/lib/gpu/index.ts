import type { AlignmentResult, AnalysisConfig, Spectrogram } from '../../contracts/index.ts';
import { estimateLag as cpuEstimateLag } from '../alignment/xcorr.ts';
import { fftReal as cpuFftReal } from '../dsp/fft.ts';
import { createSpectrumWriter } from '../dsp/spectral-frame.ts';
import { makeWindow } from '../dsp/window.ts';
import { correlationPlan, gpuEstimateLag, lagRange } from './alignment.ts';
import { GpuDevice, MAX_GPU_FFT, MIN_GPU_FFT } from './device.ts';
import { CpuRequired, untilAborted, yieldTask, type GpuMetrics, type GpuOptions } from './options.ts';

export type { GpuBackend, GpuMetrics, GpuOptions } from './options.ts';

type Samples = Float32Array | Float64Array;
export interface FftResult { re: Float64Array; im: Float64Array }

function validateSize(n: number) {
  if (!Number.isInteger(n) || n < 1 || n > 2 ** 31 || (n & (n - 1)) !== 0) {
    throw new RangeError('FFT size must be a positive power of two');
  }
}
const gpuSize = (n: number) => n >= MIN_GPU_FFT && n <= MAX_GPU_FFT;
// Provisional hardware threshold, adjustable using scripts/bench-gpu.mjs.
// Auto always uses CPU on detected software adapters.
const AUTO_WORK = 2 ** 20;

export class GpuCompute {
  #session?: Promise<GpuDevice | undefined>;
  #queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly autoWork = AUTO_WORK) {}

  #connect(): Promise<GpuDevice | undefined> {
    if (this.#session) return this.#session;
    const session = GpuDevice.create().then((gpu) => {
      if (!gpu) return;
      if (this.#session !== session) {
        gpu.device.destroy();
        return;
      }
      void gpu.device.lost.then(() => {
        if (this.#session === session) this.#session = undefined;
      });
      return gpu;
    }, () => undefined);
    this.#session = session;
    return session;
  }

  async gpuAvailable(): Promise<boolean> {
    return Boolean(await this.#connect());
  }

  dispose(): void {
    const session = this.#session;
    this.#session = undefined;
    void session?.then((gpu) => gpu?.device.destroy());
  }

  async #run<T>(work: number, options: GpuOptions, cpu: () => Promise<T>,
    accelerated: (gpu: GpuDevice, metrics: GpuMetrics) => Promise<T>): Promise<T> {
    const { signal, backend = 'auto', onMetrics } = options;
    signal?.throwIfAborted();
    const started = performance.now();
    const metrics: GpuMetrics = {
      backend: 'cpu', init: 0, compile: 0, alloc: 0, upload: 0, compute: 0, readback: 0, cleanup: 0, cpu: 0, total: 0,
    };
    if (backend !== 'cpu' && work > 0 && (backend === 'gpu' || work >= this.autoWork)) {
      const job = this.#queue.then(async () => {
        signal?.throwIfAborted();
        const init = performance.now();
        const session = this.#connect();
        const gpu = await untilAborted(session, signal);
        metrics.init = performance.now() - init;
        if (!gpu || this.#session !== session) throw new CpuRequired('WebGPU adapter or device unavailable');
        metrics.adapter = gpu.adapter;
        metrics.softwareAdapter = gpu.softwareAdapter;
        if (backend === 'auto' && gpu.softwareAdapter) throw new CpuRequired('Software WebGPU adapter');
        try {
          return await accelerated(gpu, metrics);
        } catch (error) {
          if (!(error instanceof CpuRequired) && !signal?.aborted && this.#session === session) this.dispose();
          throw error;
        }
      });
      this.#queue = job.catch(() => undefined);
      const selected = await untilAborted(job, signal).then(
        (result) => ({ used: true as const, result }),
        (error: unknown) => {
          signal?.throwIfAborted();
          metrics.fallback = error instanceof Error ? error.message : String(error);
          return { used: false as const };
        },
      );
      if (selected.used) {
        signal?.throwIfAborted();
        metrics.backend = 'gpu';
        metrics.total = performance.now() - started;
        onMetrics?.(metrics);
        return selected.result;
      }
    } else if (backend === 'gpu' && !work) {
      metrics.fallback = 'Workload outside GPU limits';
    }

    const startCpu = performance.now();
    await yieldTask(signal);
    const result = await cpu();
    signal?.throwIfAborted();
    metrics.cpu = performance.now() - startCpu;
    metrics.total = performance.now() - started;
    onMetrics?.(metrics);
    return result;
  }

  fftReal(input: Samples, options?: GpuOptions): Promise<FftResult> {
    return this.fftRealBatch(input, input.length, options);
  }

  async fftRealBatch(input: Samples, n: number, options: GpuOptions = {}): Promise<FftResult> {
    validateSize(n);
    if (input.length % n !== 0) throw new RangeError('FFT batch contains a partial transform');
    const { signal, onMetrics } = options;
    signal?.throwIfAborted();
    const result = { re: new Float64Array(input.length), im: new Float64Array(input.length) };
    return this.#run(gpuSize(n) ? input.length * Math.log2(n) : 0, options, async () => {
      for (let offset = 0; offset < input.length; offset += n) {
        if (offset && offset % (32 * n) === 0) await yieldTask(signal);
        const { re, im } = cpuFftReal(input.subarray(offset, offset + n));
        result.re.set(re, offset);
        result.im.set(im, offset);
      }
      return result;
    }, async (gpu, metrics) => {
      const tileSize = gpu.tileBatches(n) * n;
      for (let offset = 0; offset < input.length; offset += tileSize) {
        signal?.throwIfAborted();
        const length = Math.min(tileSize, input.length - offset);
        const data = new Float32Array(2 * length);
        for (let i = 0; i < length; i++) {
          const sample = input[offset + i];
          const magnitude = Math.abs(sample);
          if (!Number.isFinite(sample) || magnitude > 1e30 || (magnitude !== 0 && magnitude < 1e-30)) {
            throw new CpuRequired('FFT input exceeds the supported Float32 dynamic range');
          }
          data[2 * i] = sample;
        }
        const tile = await gpu.transform(n, data, { kind: 'fft', batches: length / n }, metrics, signal, Boolean(onMetrics));
        for (let i = 0; i < length; i++) {
          result.re[offset + i] = tile[2 * i];
          result.im[offset + i] = tile[2 * i + 1];
        }
      }
      return result;
    });
  }

  async stft(x: Float32Array, sampleRate: number, cfg: AnalysisConfig, options: GpuOptions = {}): Promise<Spectrogram> {
    const config = { ...cfg };
    const { fftSize: n, hopSize: hop, center, window, scaling, dbFloor } = config;
    const { signal, onMetrics } = options;
    if (!Number.isSafeInteger(hop) || hop <= 0) throw new RangeError('Invalid STFT hop size');
    validateSize(n);
    if (!Number.isFinite(sampleRate) || sampleRate <= 0) throw new RangeError('Invalid sample rate');
    signal?.throwIfAborted();
    const frames = Math.max(0, 1 + Math.floor((x.length - (center ? 0 : n)) / hop));
    const half = Math.floor(n / 2);
    const bins = half + 1;
    const db = new Float32Array(frames * bins);
    const frameCentres = Float64Array.from({ length: frames }, (_, i) => i * hop + (center ? 0 : half));
    const result = { config, sampleRate, frames, bins, db, frameCentres };
    const startAt = (frame: number) => frame * hop - (center ? half : 0);

    return this.#run(gpuSize(n) ? frames * n * Math.log2(n) : 0, options, async () => {
      const write = createSpectrumWriter(n, window, sampleRate, scaling, dbFloor, true);
      for (let frame = 0; frame < frames; frame++) {
        if (frame && frame % 32 === 0) await yieldTask(signal);
        write(x, startAt(frame), db, frame * bins);
      }
      return result;
    }, async (gpu, metrics) => {
      const w = makeWindow(window, n);
      let sum = 0;
      let squares = 0;
      for (const value of w) {
        sum += value;
        squares += value * value;
      }
      const edge = scaling === 'amplitude' ? 1 / (sum * sum) : 1 / (sampleRate * squares);
      const interior = edge * (scaling === 'amplitude' ? 4 : 2);
      if (!Number.isFinite(interior)) throw new CpuRequired('STFT scaling requires Float64');
      const tileFrames = gpu.tileBatches(n);
      for (let frame = 0; frame < frames; frame += tileFrames) {
        signal?.throwIfAborted();
        const count = Math.min(tileFrames, frames - frame);
        const data = new Float32Array(2 * count * n);
        const scales = new Float64Array(count);
        for (let f = 0; f < count; f++) {
          const start = startAt(frame + f);
          let peak = 0;
          for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(x[start + i] ?? 0));
          if (!Number.isFinite(peak)) throw new CpuRequired('STFT input contains non-finite samples');
          const scale = peak > 0 && (peak < 1e-12 || peak > 1e12) ? peak : 1;
          scales[f] = scale * scale;
          for (let i = 0; i < n; i++) data[2 * (f * n + i)] = ((x[start + i] ?? 0) / scale) * w[i];
        }
        const tile = await gpu.transform(n, data, { kind: 'stft', batches: count }, metrics, signal, Boolean(onMetrics));
        for (let i = 0; i < bins * count; i++) {
          const bin = i % bins;
          const scale = bin === 0 || bin === half ? edge : interior;
          const power = tile[2 * i] * scales[Math.floor(i / bins)] * scale;
          db[frame * bins + i] = Math.max(dbFloor, 10 * Math.log10(power));
        }
      }
      return result;
    });
  }

  async estimateLag(ref: Float32Array, cand: Float32Array, sampleRate: number,
    options: GpuOptions & { maxLagSamples?: number } = {}): Promise<AlignmentResult> {
    const range = lagRange(ref, cand, sampleRate, options.maxLagSamples);
    const plan = correlationPlan(ref, cand, range);
    // Tiled cross-correlation repeats the transforms for each block.
    const work = plan ? 2 * plan.tiles * plan.size * Math.log2(plan.size) : 0;
    return this.#run(work, options,
      async () => cpuEstimateLag(ref, cand, sampleRate, { maxLagSamples: range.requested }),
      (gpu, metrics) => gpuEstimateLag(gpu, ref, cand, sampleRate, range, plan!, metrics, options.signal, Boolean(options.onMetrics)));
  }
}

const shared = new GpuCompute();
export const gpuAvailable = shared.gpuAvailable.bind(shared);
export const disposeGpu = shared.dispose.bind(shared);
export const fftReal = shared.fftReal.bind(shared);
export const fftRealBatch = shared.fftRealBatch.bind(shared);
export const stft = shared.stft.bind(shared);
export const estimateLag = shared.estimateLag.bind(shared);
