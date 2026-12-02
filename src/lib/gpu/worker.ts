import { LabSoundError, type AlignmentResult, type AnalysisConfig, type Spectrogram } from '../../contracts/index.ts';
import { untilAborted } from './options.ts';
import type { FftResult, GpuBackend, GpuMetrics, GpuOptions } from './index.ts';
import { admitStft } from './stft-budget.ts';

type FftTask = { kind: 'fft'; input: Float32Array | Float64Array; n: number };
type StftTask = { kind: 'stft'; input: Float32Array; sampleRate: number; config: AnalysisConfig };
type LagTask = { kind: 'lag'; ref: Float32Array; cand: Float32Array; sampleRate: number; maxLagSamples?: number };
type Task = FftTask | StftTask | LagTask | { kind: 'available' };
type Result<T extends Task> = T extends FftTask ? FftResult : T extends StftTask ? Spectrogram : T extends LagTask ? AlignmentResult : boolean;
export type GpuWorkerRequest = Task & { backend?: GpuBackend; measure: boolean; autoWork?: number };
export type GpuWorkerReply =
  | { ok: true; result: Result<Task>; metrics?: GpuMetrics }
  | { ok: false; name: string; message: string; labSound?: Pick<LabSoundError, 'code' | 'params'> };

export interface GpuWorkerOptions {
  autoWork?: number;
  workerFactory?: () => Worker;
}

export class GpuWorker {
  #worker?: Worker;
  #lifetime = new AbortController();
  #queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly defaults: GpuWorkerOptions = {}) {}

  #getWorker(): Worker {
    return this.#worker ??= this.defaults.workerFactory?.()
      ?? new Worker(new URL('../../workers/gpu.worker.ts', import.meta.url), { type: 'module' });
  }

  #terminate(): void {
    this.#worker?.terminate();
    this.#worker = undefined;
  }

  #request<T extends Task>(task: T, options: GpuOptions): Promise<Result<T>> {
    const { backend, signal, onMetrics } = options;
    const lifetime = this.#lifetime.signal;
    const combined = signal ? AbortSignal.any([lifetime, signal]) : lifetime;
    const request: GpuWorkerRequest = { ...task, backend, measure: Boolean(onMetrics), autoWork: this.defaults.autoWork };
    const run = this.#queue.then(() => {
      combined.throwIfAborted();
      if (task.kind === 'stft') admitStft(task.input, task.sampleRate, task.config, backend, true);
      const worker = this.#getWorker();
      return new Promise<GpuWorkerReply>((resolve, reject) => {
        const cleanup = () => {
          worker.removeEventListener('message', message);
          worker.removeEventListener('error', error);
          worker.removeEventListener('messageerror', decodeError);
          combined.removeEventListener('abort', abort);
        };
        const message = (event: MessageEvent<GpuWorkerReply>) => {
          cleanup();
          resolve(event.data);
        };
        const fail = (reason: unknown) => {
          cleanup();
          this.#terminate();
          reject(reason);
        };
        const error = (event: ErrorEvent) => fail(event.error ?? new Error(event.message));
        const decodeError = () => fail(new Error('Could not read the GPU worker response'));
        const abort = () => fail(combined.reason);
        worker.addEventListener('message', message);
        worker.addEventListener('error', error);
        worker.addEventListener('messageerror', decodeError);
        combined.addEventListener('abort', abort, { once: true });
        if (combined.aborted) {
          abort();
          return;
        }
        try {
          worker.postMessage(request);
        } catch (cause) {
          fail(cause);
        }
      });
    }).then((reply) => {
      combined.throwIfAborted();
      if (!reply.ok) {
        if (reply.labSound) throw new LabSoundError(reply.labSound.code, reply.labSound.params);
        const error = new Error(reply.message);
        error.name = reply.name;
        throw error;
      }
      if (reply.metrics) onMetrics?.(reply.metrics);
      return reply.result as Result<T>;
    });
    this.#queue = run.catch(() => undefined);
    // A queued request can reject without waiting for the active request.
    if (!signal) return run;
    return untilAborted(run, signal);
  }

  gpuAvailable(options: Pick<GpuOptions, 'signal'> = {}): Promise<boolean> {
    return this.#request({ kind: 'available' }, options);
  }

  fftReal(input: FftTask['input'], options?: GpuOptions): Promise<FftResult> {
    return this.fftRealBatch(input, input.length, options);
  }

  fftRealBatch(input: FftTask['input'], n: number, options: GpuOptions = {}): Promise<FftResult> {
    return this.#request({ kind: 'fft', input, n }, options);
  }

  stft(input: Float32Array, sampleRate: number, config: AnalysisConfig, options: GpuOptions = {}): Promise<Spectrogram> {
    return this.#request({ kind: 'stft', input, sampleRate, config: { ...config } }, options);
  }

  estimateLag(ref: Float32Array, cand: Float32Array, sampleRate: number,
    options: GpuOptions & { maxLagSamples?: number } = {}): Promise<AlignmentResult> {
    return this.#request({ kind: 'lag', ref, cand, sampleRate, maxLagSamples: options.maxLagSamples }, options);
  }

  dispose(): void {
    this.#lifetime.abort();
    this.#terminate();
  }
}
