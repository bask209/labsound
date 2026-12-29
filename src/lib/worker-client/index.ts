import { LabSoundError, type AlignmentResult, type AnalysisConfig, type DecodedAudio } from '../../contracts';
import { readAlignmentPcm, type AlignmentRead } from '../alignment/recording';
import { provenanceExcerpts } from '../provenance/recording';
import { guardBytes, type DecodeRange } from '../audio/pcm';
import { estimateStftBytes, requireBudget } from '../memory/budget';
import { averageSpectrumScratchBytes } from '../dsp/avgspec';
import { cachedAdapterFailure, rememberAdapterFailure } from '../gpu/preference';
import type { DisplayPreference } from '../gpu/select';
import { checkCancelled } from './checkpoint';
import { runAnalysis } from './operations';
import {
  ANALYSIS_VERSION, MAIN_THREAD_AUDIO_REASON,
  type AnalysisReply, type AnalysisRequest, type AnalysisResult, type AnalysisTask, type LoudnessConfig,
} from './protocol';

export type { AnalysisReply, AnalysisRequest, LoudnessConfig } from './protocol';

export interface AnalysisOptions {
  signal?: AbortSignal;
  onProgress?: (fraction: number) => void;
}

export type LoudnessOptions = AnalysisOptions & LoudnessConfig;

export interface AnalysisClientOptions {
  workerFactory?: () => Worker;
  onRepeatedStartupFailure?: () => void;
}

class WorkerUnavailable extends Error {}

function copyAudio(audio: DecodedAudio) {
  const { sourceId, sampleRate, channels, frames, float, bitsPerSample, channelMask } = audio;
  return {
    sourceId, sampleRate, channels, frames, bitsPerSample, channelMask,
    float: float.map(channel => new Float32Array(channel)),
  };
}

function transferableTask(task: AnalysisTask): { task: AnalysisTask; buffers: Transferable[] } {
  switch (task.op) {
    case 'decode': {
      const { bytes: source, workspaceBytes } = task.payload;
      guardBytes(source.byteLength * 2);
      if (workspaceBytes !== undefined) requireBudget(workspaceBytes + source.byteLength * 2);
      const bytes = new Uint8Array(task.payload.bytes);
      return { task: { ...task, payload: { ...task.payload, bytes } }, buffers: [bytes.buffer] };
    }
    case 'displayStatus':
    case 'gpuDiagnostic':
      return { task, buffers: [] };
    case 'displayStft':
    case 'stft': {
      const estimate = estimateStftBytes(task.payload.input.length, task.payload.config);
      if (task.op === 'displayStft') requireBudget(estimate + (task.payload.workspaceBytes ?? 0));
      else guardBytes(estimate);
      const input = new Float32Array(task.payload.input);
      const copy: AnalysisTask = task.op === 'displayStft'
        ? { op: 'displayStft', payload: { ...task.payload, input } }
        : { op: 'stft', payload: { ...task.payload, input } };
      return { task: copy, buffers: [input.buffer] };
    }
    case 'averageSpectrum': {
      requireBudget(task.payload.input.byteLength * 2 + averageSpectrumScratchBytes);
      const input = new Float32Array(task.payload.input);
      return { task: { ...task, payload: { ...task.payload, input } }, buffers: [input.buffer] };
    }
    case 'compare': {
      const { ref: inputRef, cand: inputCand, workspaceBytes } = task.payload;
      const pcmBytes = [...inputRef.float, ...inputCand.float].reduce((sum, view) => sum + view.byteLength, 0);
      const intBytes = [...(inputRef.int ?? []), ...(inputCand.int ?? [])].reduce((sum, view) => sum + view.byteLength, 0);
      guardBytes(pcmBytes * 2 + intBytes);
      if (workspaceBytes !== undefined) requireBudget(workspaceBytes + pcmBytes);
      const ref = copyAudio(inputRef);
      const cand = copyAudio(inputCand);
      const buffers = [...ref.float, ...cand.float].map(channel => channel.buffer);
      return { task: { ...task, payload: { ...task.payload, ref, cand } }, buffers };
    }
    case 'matching':
      return { task, buffers: [task.payload.pcmPort] };
    case 'provenance': {
      const { excerpts, workspaceBytes } = task.payload;
      const size = excerpts.reduce((total, { audio }) =>
        [...audio.float, ...(audio.int ?? [])].reduce((bytes, channel) => bytes + channel.byteLength, total), 0);
      requireBudget(workspaceBytes + size + 8 * 2 ** 20);
      const copies = excerpts.map(({ start, audio }) => ({
        start, audio: { ...copyAudio(audio), int: audio.int?.map(channel => new Int32Array(channel)) },
      }));
      const buffers = copies.flatMap(({ audio }) => [...audio.float, ...(audio.int ?? [])].map(channel => channel.buffer));
      return { task: { ...task, payload: { excerpts: copies, workspaceBytes } }, buffers };
    }
    case 'playbackRender': {
      const { channels, sampleRate, playbackRate, gainDb } = task.payload;
      guardBytes(channels.reduce((sum, channel) =>
        sum + channel.byteLength * 2 + Math.round(channel.length * playbackRate / sampleRate) * (gainDb === null ? 4 : 8), 0));
      const copies = channels.map(channel => new Float32Array(channel));
      return { task: { ...task, payload: { ...task.payload, channels: copies } }, buffers: copies.map(channel => channel.buffer) };
    }
    case 'loudness': {
      guardBytes(task.payload.channels.reduce((sum, channel) => sum + channel.byteLength * 2, 0));
      const channels = task.payload.channels.map(channel => new Float32Array(channel));
      return { task: { ...task, payload: { ...task.payload, channels } }, buffers: channels.map(channel => channel.buffer) };
    }
  }
}

export class AnalysisClient {
  #worker?: Worker;
  #workerStarted = false;
  #startupFailures = 0;
  #nextId = 1;
  #queue: Promise<unknown> = Promise.resolve();
  #lifetime = new AbortController();

  constructor(private readonly options: AnalysisClientOptions = {}) {}

  decode(bytes: Uint8Array, options: AnalysisOptions & { workspaceBytes?: number; range?: DecodeRange } = {}): Promise<AnalysisResult<'decode'>> {
    return this.#request({ op: 'decode', payload: { bytes, workspaceBytes: options.workspaceBytes, range: options.range } }, options);
  }

  stft(input: Float32Array, sampleRate: number, config: AnalysisConfig, options: AnalysisOptions & { landmarks?: boolean } = {}): Promise<AnalysisResult<'stft'>> {
    return this.#request({ op: 'stft', payload: { input, sampleRate, config: { ...config }, landmarks: options.landmarks } }, options);
  }

  async displayStft(input: Float32Array, sampleRate: number, config: AnalysisConfig, preference: DisplayPreference,
    options: AnalysisOptions & { workspaceBytes?: number } = {}): Promise<AnalysisResult<'displayStft'>> {
    const result = await this.#request({
      op: 'displayStft',
      payload: { input, sampleRate, config: { ...config }, preference, workspaceBytes: options.workspaceBytes,
        cachedFailure: cachedAdapterFailure() },
    }, options);
    rememberAdapterFailure(result.evidence);
    return result;
  }

  async displayStatus(preference: DisplayPreference, options: AnalysisOptions = {}): Promise<AnalysisResult<'displayStatus'>> {
    const result = await this.#request({
      op: 'displayStatus', payload: { preference, cachedFailure: cachedAdapterFailure() },
    }, options);
    rememberAdapterFailure(result);
    return result;
  }

  gpuDiagnostic(options: AnalysisOptions = {}): Promise<AnalysisResult<'gpuDiagnostic'>> {
    return this.#request({ op: 'gpuDiagnostic', payload: null }, options);
  }

  averageSpectrum(input: Float32Array, sampleRate: number, options: AnalysisOptions = {}): Promise<AnalysisResult<'averageSpectrum'>> {
    return this.#request({ op: 'averageSpectrum', payload: { input, sampleRate } }, options);
  }

  compare(ref: DecodedAudio, cand: DecodedAudio, options: AnalysisOptions & { workspaceBytes?: number; prealigned?: AlignmentResult } = {}): Promise<AnalysisResult<'compare'>> {
    return this.#request({ op: 'compare', payload: { ref, cand, workspaceBytes: options.workspaceBytes, prealigned: options.prealigned } }, options);
  }

  matching(ref: DecodedAudio, cand: DecodedAudio, options: AnalysisOptions & { workspaceBytes: number }): Promise<AnalysisResult<'matching'>> {
    const channel = new MessageChannel();
    const pcm = [ref, cand];
    channel.port1.onmessage = ({ data }: MessageEvent<AlignmentRead>) => {
      const { source, start, end } = data;
      const audio = pcm[source];
      if (!audio || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
          start < 0 || end < start || end > audio.frames || end - start > 4 * audio.sampleRate + 1) {
        channel.port1.postMessage(null);
        return;
      }
      const samples = readAlignmentPcm(audio, start, end);
      channel.port1.postMessage(samples, [samples.buffer]);
    };
    const metadata = ({ sampleRate, channels, frames, sourceId }: DecodedAudio) => ({ sampleRate, channels, frames, sourceId });
    return this.#request({
      op: 'matching', payload: { ref: metadata(ref), cand: metadata(cand), pcmPort: channel.port2, workspaceBytes: options.workspaceBytes },
    }, options).finally(() => {
      channel.port1.close();
      channel.port2.close();
    });
  }

  provenance(audio: DecodedAudio, options: AnalysisOptions & { workspaceBytes?: number } = {}): Promise<AnalysisResult<'provenance'>> {
    const excerpts = provenanceExcerpts(audio);
    const workspaceBytes = options.workspaceBytes ?? [...audio.float, ...(audio.int ?? [])].reduce((sum, ch) => sum + ch.byteLength, 0);
    return this.#request({ op: 'provenance', payload: { excerpts, workspaceBytes } }, options);
  }

  loudness(channels: Float32Array[], sampleRate: number, options: LoudnessOptions = {}): Promise<AnalysisResult<'loudness'>> {
    const { range, channelWeights, channelMask } = options;
    const config = { range: range && { ...range }, channelWeights: channelWeights?.slice(), channelMask };
    return this.#request({ op: 'loudness', payload: { channels, sampleRate, config } }, options);
  }

  /** Resample a source to the output rate and, with `gainDb`, measure what the listener will hear. */
  playbackRender(channels: Float32Array[], sampleRate: number, playbackRate: number, gainDb: number | null,
    options: AnalysisOptions = {}): Promise<AnalysisResult<'playbackRender'>> {
    return this.#request({ op: 'playbackRender', payload: { channels, sampleRate, playbackRate, gainDb } }, options);
  }

  /** Wait for the active worker to release its scratch after a cancellation. */
  async idle(): Promise<void> { await this.#queue; }

  /** Start the worker before its first task, so its code downloads while the recording does. */
  warm(): void {
    if (this.#worker || this.#lifetime.signal.aborted) return;
    try {
      const worker = this.#getWorker();
      // A task that is already waiting has its own listener; one that comes later must not wait for a dead worker.
      worker.addEventListener('error', (event) => {
        if (this.#worker !== worker || this.#workerStarted) return;
        event.preventDefault();
        this.#recordStartupFailure();
        this.#terminate();
      }, { once: true });
    } catch { /* the first task falls back */ }
  }

  dispose(): void {
    this.#lifetime.abort();
    this.#terminate();
  }

  #terminate(): void {
    this.#worker?.terminate();
    this.#worker = undefined;
    this.#workerStarted = false;
  }

  #recordStartupFailure() {
    if (++this.#startupFailures === 2) this.options.onRepeatedStartupFailure?.();
  }

  #getWorker(): Worker {
    if (!this.#worker) {
      try {
        this.#worker = this.options.workerFactory?.()
          ?? new Worker(new URL('../../workers/analysis.worker.ts', import.meta.url), { type: 'module' });
      } catch {
        this.#recordStartupFailure();
        throw new WorkerUnavailable();
      }
    }
    return this.#worker;
  }

  #request<T extends AnalysisTask>(task: T, options: AnalysisOptions): Promise<AnalysisResult<T['op']>> {
    const { signal: caller, onProgress } = options;
    const lifetime = this.#lifetime.signal;
    const signal = caller ? AbortSignal.any([lifetime, caller]) : lifetime;
    if (signal.aborted) return Promise.reject(new LabSoundError('E_CANCELLED'));

    let lastProgress = -1;
    const progress = (fraction: number) => {
      if (signal.aborted || !Number.isFinite(fraction) || fraction < 0 || fraction > 1 || fraction <= lastProgress) return;
      lastProgress = fraction;
      onProgress?.(fraction);
    };
    const run = this.#queue.then(async () => {
      checkCancelled(signal);
      return await this.#run(task, signal, progress) as AnalysisResult<T['op']>;
    });
    // Keep one live execution per client even if its public promise was cancelled.
    this.#queue = run.then(() => undefined, () => undefined);
    // A queued request can reject immediately without waiting for its turn.
    return new Promise((resolve, reject) => {
      const abort = () => reject(new LabSoundError('E_CANCELLED'));
      signal.addEventListener('abort', abort, { once: true });
      void run.then(
        (result) => {
          signal.removeEventListener('abort', abort);
          resolve(result);
        },
        (error: unknown) => {
          signal.removeEventListener('abort', abort);
          reject(error);
        },
      );
    });
  }

  async #run(task: AnalysisTask, signal: AbortSignal, progress: (fraction: number) => void): Promise<AnalysisResult> {
    try {
      const result = await this.#runWorker(task, signal, progress);
      checkCancelled(signal);
      return result;
    } catch (error) {
      checkCancelled(signal);
      if (error instanceof RangeError) throw new LabSoundError('E_TOO_LARGE');
      const needsWebAudio = task.op === 'decode' && error instanceof LabSoundError &&
        error.code === 'E_UNSUPPORTED_CODEC' && error.params.reason === MAIN_THREAD_AUDIO_REASON;
      if (!(error instanceof WorkerUnavailable) && !needsWebAudio) throw error;
    }
    if (task.op === 'displayStft' || task.op === 'displayStatus' || task.op === 'gpuDiagnostic') {
      throw new LabSoundError('E_INTERNAL', { reason: 'worker-unavailable' });
    }
    if (task.op === 'matching' || task.op === 'provenance') throw new LabSoundError('E_INTERNAL', { reason: 'analysis-worker-required' });
    // Comparison returns overlapping views. Give those results their own PCM on both paths.
    try {
      if (task.op === 'compare') task = transferableTask(task).task;
    } catch (error) {
      if (error instanceof RangeError) throw new LabSoundError('E_TOO_LARGE');
      throw error;
    }
    try {
      return await runAnalysis(task, signal, progress, false);
    } catch (error) {
      throw error instanceof LabSoundError ? error : new LabSoundError('E_INTERNAL');
    }
  }

  #runWorker(task: AnalysisTask, signal: AbortSignal, progress: (fraction: number) => void): Promise<AnalysisResult> {
    const worker = this.#getWorker();
    const id = this.#nextId++;
    let transfer: ReturnType<typeof transferableTask>;
    try {
      transfer = transferableTask(task);
    } catch (error) {
      // A worker that has never replied may still be loading without an error listener.
      if (!this.#workerStarted) this.#terminate();
      throw error;
    }
    const request: AnalysisRequest = { v: ANALYSIS_VERSION, id, ...transfer.task };

    return new Promise((resolve, reject) => {
      const cleanup = () => {
        worker.removeEventListener('message', receive);
        worker.removeEventListener('error', workerError);
        worker.removeEventListener('messageerror', messageError);
        signal.removeEventListener('abort', cancel);
      };
      const failWorker = (error: unknown) => {
        cleanup();
        this.#terminate();
        reject(error);
      };
      const receive = ({ data }: MessageEvent<AnalysisReply>) => {
        if (data?.v !== ANALYSIS_VERSION || data.id !== id) return;
        this.#workerStarted = true;
        this.#startupFailures = 0;
        if (data.type === 'progress') {
          try {
            progress(data.fraction);
          } catch {
            failWorker(new LabSoundError('E_INTERNAL'));
          }
          return;
        }
        if (data.type === 'result' || data.type === 'error') {
          cleanup();
          if (data.type === 'result') resolve(data.result);
          else reject(new LabSoundError(data.code, data.params));
        }
      };
      const workerError = (event: ErrorEvent) => {
        event.preventDefault();
        const started = this.#workerStarted;
        if (!started) this.#recordStartupFailure();
        failWorker(started ? new LabSoundError('E_INTERNAL') : new WorkerUnavailable());
      };
      const messageError = () => failWorker(new LabSoundError('E_INTERNAL', { reason: 'worker-message' }));
      const cancel = () => {
        if (this.#lifetime.signal.aborted) {
          failWorker(new LabSoundError('E_CANCELLED'));
          return;
        }
        try {
          const request: AnalysisRequest = { v: ANALYSIS_VERSION, id, op: 'cancel', payload: null };
          worker.postMessage(request);
        } catch {
          failWorker(new LabSoundError('E_CANCELLED'));
        }
      };

      worker.addEventListener('message', receive);
      worker.addEventListener('error', workerError);
      worker.addEventListener('messageerror', messageError);
      signal.addEventListener('abort', cancel, { once: true });
      try {
        worker.postMessage(request, transfer.buffers);
      } catch {
        if (!this.#workerStarted) {
          this.#recordStartupFailure();
          failWorker(new WorkerUnavailable());
        } else failWorker(new LabSoundError('E_INTERNAL', { reason: 'worker-post' }));
      }
    });
  }
}
