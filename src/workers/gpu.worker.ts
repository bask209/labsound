import { LabSoundError } from '../contracts/index.ts';
import { GpuCompute, type GpuMetrics } from '../lib/gpu/index.ts';
import type { GpuWorkerReply, GpuWorkerRequest } from '../lib/gpu/worker.ts';

const scope = globalThis as unknown as DedicatedWorkerGlobalScope;
let engine: GpuCompute | undefined;

scope.addEventListener('message', async ({ data }: MessageEvent<GpuWorkerRequest>) => {
  const compute = engine ??= new GpuCompute(data.autoWork);
  let metrics: GpuMetrics | undefined;
  const options = {
    backend: data.backend,
    onMetrics: data.measure ? (result: GpuMetrics) => { metrics = result; } : undefined,
  };
  const send = (reply: GpuWorkerReply, transfer: Transferable[] = []) => scope.postMessage(reply, transfer);
  try {
    switch (data.kind) {
      case 'available':
        send({ ok: true, result: await compute.gpuAvailable() });
        break;
      case 'fft': {
        const result = await compute.fftRealBatch(data.input, data.n, options);
        send({ ok: true, result, metrics }, [result.re.buffer, result.im.buffer]);
        break;
      }
      case 'stft': {
        const result = await compute.stft(data.input, data.sampleRate, data.config, options);
        send({ ok: true, result, metrics }, [result.db.buffer, result.frameCentres.buffer]);
        break;
      }
      case 'lag': {
        const result = await compute.estimateLag(data.ref, data.cand, data.sampleRate, { ...options, maxLagSamples: data.maxLagSamples });
        send({ ok: true, result, metrics });
        break;
      }
    }
  } catch (cause) {
    const error = cause instanceof Error ? cause : new Error(String(cause));
    const labSound = error instanceof LabSoundError ? { code: error.code, params: error.params } : undefined;
    send({ ok: false, name: error.name, message: error.message, labSound });
  }
});
