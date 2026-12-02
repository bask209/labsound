import { fftReal } from '../dsp/fft';
import { deviceBudget } from '../memory/budget';
import { MAX_GPU_FFT } from './device';
import type { GpuOptions } from './index';
import { untilAborted, yieldTask } from './options';
import { fftError, fftProbe, PARITY_LIMITS, within } from './parity';
import { GpuSelector, type BackendEvidence } from './select';
import { usage, type Buffer } from './webgpu';

const FFT_SIZES = [1024, 2048, 4096, 8192, 16384, 32768, 65536];
const TIMING_RUNS = 5;
const MEMORY_CAP = 8 * 1024 ** 2;
const MEMORY_STEPS = [1, 2, 4, 8].map((mib) => mib * 1024 ** 2);
const LOAD_MS = 900;

interface FftDiagnostic {
  size: number;
  cpuMedianMs: number;
  gpuMedianMs: number | null;
  parityError: number | null;
  status: 'pass' | 'fail' | 'outside-range' | 'unavailable';
}

interface MemoryDiagnostic {
  capBytes: number;
  tested: Array<{ bytes: number; passed: boolean }>;
}

export interface DiagnosticReport {
  schema: 'labsound.gpu-diagnostic@1';
  selection: BackendEvidence;
  tolerances: typeof PARITY_LIMITS;
  fftTimingRuns: number;
  fft: FftDiagnostic[];
  memory: MemoryDiagnostic | null;
  load: { cpuTransforms: number; gpuTransforms: number };
  deviceLoss: { lossObserved: boolean; fallbackObserved: boolean; recovery: BackendEvidence | null } | null;
}

function median(samples: number[]): number {
  return samples.sort((a, b) => a - b)[Math.floor(samples.length / 2)];
}

function observedGpu(signal: AbortSignal, onBackend: (accelerated: boolean) => void): GpuOptions {
  return {
    backend: 'gpu', signal, measurePhases: false,
    onMetrics: (metrics) => onBackend(metrics.backend === 'gpu'),
  };
}

async function benchmarkFft(size: number, selector: GpuSelector, signal: AbortSignal): Promise<FftDiagnostic> {
  const input = fftProbe(size);
  let reference = fftReal(input);
  const cpu: number[] = [];
  for (let i = 0; i < TIMING_RUNS; i++) {
    await yieldTask(signal);
    const started = performance.now();
    reference = fftReal(input);
    cpu.push(performance.now() - started);
  }
  const outcome: FftDiagnostic = {
    size, cpuMedianMs: median(cpu), gpuMedianMs: null, parityError: null,
    status: size > MAX_GPU_FFT ? 'outside-range' : 'unavailable',
  };
  if (size > MAX_GPU_FFT) return outcome;
  await selector.withGpu(signal, async (compute, jobSignal) => {
    let accelerated = false;
    const options = observedGpu(jobSignal, (used) => { accelerated = used; });
    const gpu: number[] = [];
    let maxError = 0;
    for (let i = -1; i < TIMING_RUNS; i++) {
      const started = performance.now();
      const result = await compute.fftReal(input, options);
      const elapsed = performance.now() - started;
      if (!accelerated) return;
      if (i >= 0) gpu.push(elapsed);
      const error = fftError(result, reference);
      maxError = error === null ? Infinity : Math.max(error, maxError);
    }
    outcome.gpuMedianMs = median(gpu);
    outcome.parityError = Number.isFinite(maxError) ? maxError : null;
    outcome.status = within(outcome.parityError, PARITY_LIMITS.fftRelative) ? 'pass' : 'fail';
  });
  return outcome;
}

async function memoryProbe(selector: GpuSelector, signal: AbortSignal): Promise<MemoryDiagnostic | null> {
  return selector.withGpu(signal, async (_compute, jobSignal, device) => {
    const capBytes = Math.min(MEMORY_CAP, device.limits.maxBufferSize, device.limits.maxStorageBufferBindingSize,
      Math.floor(deviceBudget().bytes / 8));
    const tested: MemoryDiagnostic['tested'] = [];
    for (const bytes of MEMORY_STEPS) {
      if (bytes > capBytes) break;
      jobSignal.throwIfAborted();
      let buffer: Buffer | undefined;
      let completed = false;
      device.pushErrorScope('out-of-memory');
      device.pushErrorScope('validation');
      try {
        buffer = device.createBuffer({ size: bytes, usage: usage.storage | usage.copyDst });
        device.queue.writeBuffer(buffer, 0, new Uint8Array(bytes));
        await untilAborted(device.queue.onSubmittedWorkDone(), jobSignal);
        completed = true;
      } finally {
        buffer?.destroy();
        const errors = await untilAborted(Promise.all([device.popErrorScope(), device.popErrorScope()]), jobSignal);
        const passed = completed && errors.every((error) => error === null);
        tested.push({ bytes, passed });
      }
      if (!tested.at(-1)?.passed) break;
    }
    return { capBytes, tested };
  });
}

async function stress(selector: GpuSelector, signal: AbortSignal): Promise<DiagnosticReport['load']> {
  const input = fftProbe(4096);
  let cpuTransforms = 0, gpuTransforms = 0;
  const until = performance.now() + LOAD_MS;
  const gpu = selector.withGpu(signal, async (compute, jobSignal) => {
    const options = observedGpu(jobSignal, (used) => { if (used) gpuTransforms++; });
    do { await compute.fftReal(input, options); } while (performance.now() < until);
  });
  const cpu = async () => {
    do {
      await yieldTask(signal);
      for (let i = 0; i < 16; i++) fftReal(input);
      cpuTransforms += 16;
    } while (performance.now() < until);
  };
  await Promise.all([cpu(), gpu]);
  return { cpuTransforms, gpuTransforms };
}

export async function runGpuDiagnostic(signal: AbortSignal, progress: (fraction: number) => void): Promise<DiagnosticReport> {
  const selector = GpuSelector.forDiagnostic();
  try {
    progress(0.04);
    const selection = await selector.select('auto', Infinity, signal);
    const fft: FftDiagnostic[] = [];
    for (const [index, size] of FFT_SIZES.entries()) {
      progress(0.16 + 0.06 * index);
      fft.push(await benchmarkFft(size, selector, signal));
    }
    progress(0.64);
    const memory = await memoryProbe(selector, signal);
    progress(0.76);
    const load = await stress(selector, signal);
    progress(0.9);
    let deviceLoss: DiagnosticReport['deviceLoss'] = null;
    if (selection.shaderExecuted && selector.evidence.reason !== 'device-lost') {
      const lossObserved = await selector.simulateDeviceLoss(signal);
      const fallbackObserved = lossObserved && await selector.withGpu(signal, async () => true) === null;
      const recovery = lossObserved ? await selector.select('auto', Infinity, signal) : null;
      deviceLoss = { lossObserved, fallbackObserved, recovery };
    }
    return { schema: 'labsound.gpu-diagnostic@1', selection, tolerances: PARITY_LIMITS, fftTimingRuns: TIMING_RUNS, fft, memory, load, deviceLoss };
  } finally {
    selector.dispose();
  }
}
