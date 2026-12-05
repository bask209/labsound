import { kernels } from './shaders.ts';
import { browserGpu, usage, type Adapter, type Buffer, type Device, type Limits } from './webgpu.ts';
import { untilAborted, type GpuMetrics } from './options.ts';

const entries = ['initial', 'stage', 'spectrum', 'cross', 'correlation'] as const;
type Kernel = typeof entries[number];
type Pipeline = Awaited<ReturnType<Device['createComputePipelineAsync']>>;
export const MIN_GPU_FFT = 256;
export const MAX_GPU_FFT = 16384;
export const COMPLEX_BYTES = 8;
export const TILE_BYTES = 2 * 1024 * 1024;

export type Transform =
  | { kind: 'fft'; batches: number }
  | { kind: 'stft'; batches: number }
  | { kind: 'correlation'; batches: 1; first: number; count: number; negativeSupport: number };

function bufferLimit(limits: Limits) {
  return Math.min(TILE_BYTES, limits.maxBufferSize, limits.maxStorageBufferBindingSize);
}

export function supportsCompute(limits: Limits): boolean {
  return bufferLimit(limits) >= MAX_GPU_FFT * COMPLEX_BYTES
    && limits.maxComputeInvocationsPerWorkgroup >= 128 && limits.maxComputeWorkgroupSizeX >= 128
    && limits.maxComputeWorkgroupStorageSize >= 256 * COMPLEX_BYTES
    && limits.maxComputeWorkgroupsPerDimension >= MAX_GPU_FFT / 128;
}

function adapterLabel(adapter: Adapter): string {
  const info = adapter.info;
  return [info?.vendor, info?.architecture, info?.device, info?.description].filter(Boolean).join(' ');
}

export function isSoftwareAdapter(adapter: Adapter): boolean {
  return Boolean(adapter.isFallbackAdapter || adapter.info?.isFallbackAdapter)
    || /swiftshader|llvmpipe|lavapipe|softpipe|software|\bwarp\b|basic render/i.test(adapterLabel(adapter));
}

export class GpuDevice {
  #pipelines?: Promise<Record<Kernel, Pipeline>>;
  #twiddles = new Map<number, Float32Array>();
  readonly adapter: string;
  readonly softwareAdapter = false;

  private constructor(readonly device: Device, adapter: Adapter) {
    this.adapter = adapterLabel(adapter) || 'unidentified';
  }

  static async create(adapter?: Adapter, signal?: AbortSignal): Promise<GpuDevice | undefined> {
    adapter ??= await browserGpu()?.requestAdapter() ?? undefined;
    signal?.throwIfAborted();
    if (!adapter || isSoftwareAdapter(adapter) || (adapter.limits && !supportsCompute(adapter.limits))) return;
    const device = await adapter.requestDevice();
    const abort = () => device.destroy();
    signal?.addEventListener('abort', abort, { once: true });
    try {
      signal?.throwIfAborted();
      if (!supportsCompute(device.limits)) {
        device.destroy();
        return;
      }
      const module = device.createShaderModule({ code: '@compute @workgroup_size(1) fn probe() {}' });
      const pipeline = await untilAborted(device.createComputePipelineAsync({
        layout: 'auto', compute: { module, entryPoint: 'probe' },
      }), signal);
      const encoder = device.createCommandEncoder();
      const pass = encoder.beginComputePass();
      pass.setPipeline(pipeline);
      pass.dispatchWorkgroups(1, 1);
      pass.end();
      signal?.throwIfAborted();
      device.queue.submit([encoder.finish()]);
      await untilAborted(device.queue.onSubmittedWorkDone(), signal);
      return new GpuDevice(device, adapter);
    } catch {
      device.destroy();
      signal?.throwIfAborted();
      return;
    } finally {
      signal?.removeEventListener('abort', abort);
    }
  }

  tileBatches(n: number): number {
    return Math.min(this.device.limits.maxComputeWorkgroupsPerDimension, Math.floor(bufferLimit(this.device.limits) / (n * COMPLEX_BYTES)));
  }

  #compile() {
    this.#pipelines ??= (async () => {
      const module = this.device.createShaderModule({ code: kernels });
      const pipelines = await Promise.all(entries.map(async (entryPoint) => [
        entryPoint, await this.device.createComputePipelineAsync({ layout: 'auto', compute: { module, entryPoint } }),
      ] as const));
      return Object.fromEntries(pipelines) as Record<Kernel, Pipeline>;
    })();
    return this.#pipelines;
  }

  async transform(n: number, input: Float32Array, operation: Transform, metrics: GpuMetrics, signal?: AbortSignal,
    measure = false): Promise<Float32Array> {
    const device = this.device;
    const buffers: Buffer[] = [];
    const allocate = (size: number, flags: number) => {
      const buffer = device.createBuffer({ size, usage: flags });
      buffers.push(buffer);
      return buffer;
    };
    const { kind, batches } = operation;
    const count = kind === 'correlation' ? operation.count : kind === 'stft' ? n / 2 + 1 : n;
    const bytes = batches * count * COMPLEX_BYTES;
    let started = performance.now();
    const pipelines = await untilAborted(this.#compile(), signal);
    metrics.compile += performance.now() - started;
    signal?.throwIfAborted();

    device.pushErrorScope('internal');
    device.pushErrorScope('out-of-memory');
    device.pushErrorScope('validation');
    let output: Float32Array;
    try {
      started = performance.now();
      let src = allocate(input.byteLength, usage.storage | usage.copyDst | usage.copySrc);
      let dst = allocate(input.byteLength, usage.storage | usage.copyDst | usage.copySrc);
      const twiddles = allocate(n * 4, usage.storage | usage.copyDst);
      const staging = allocate(bytes, usage.copyDst | usage.mapRead);
      const final = kind === 'fft' ? undefined : allocate(bytes, usage.storage | usage.copySrc);
      const encoder = device.createCommandEncoder();
      const parameters: [Buffer, Uint32Array][] = [];

      const dispatch = (kernel: Kernel, x: number, step: number, offset: number, target: Buffer) => {
        const params = allocate(16, usage.uniform | usage.copyDst);
        parameters.push([params, new Uint32Array([n, step, offset, count])]);
        const pipeline = pipelines[kernel];
        const bindings = [{ binding: 0, resource: { buffer: src } }, { binding: 2, resource: { buffer: target } },
          { binding: 3, resource: { buffer: params } }];
        if (kernel === 'initial' || kernel === 'stage') bindings.push({ binding: 1, resource: { buffer: twiddles } });
        const group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: bindings });
        const pass = encoder.beginComputePass();
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        pass.dispatchWorkgroups(x, batches);
        pass.end();
      };
      const swap = () => { [src, dst] = [dst, src]; };
      const fft = (inverse: number) => {
        dispatch('initial', n / 256, 32 - Math.log2(n), inverse, dst);
        swap();
        for (let half = 256; half < n; half *= 2) {
          dispatch('stage', n / 256, half, inverse, dst);
          swap();
        }
      };

      const upload = src;
      fft(0);
      if (kind === 'correlation') {
        dispatch('cross', n / 128, 0, 0, dst);
        swap();
        fft(1);
        dispatch('correlation', Math.ceil(count / 128), operation.negativeSupport, operation.first, final!);
      } else if (kind === 'stft') {
        dispatch('spectrum', Math.ceil(count / 128), 0, 0, final!);
      }

      let coefficients = this.#twiddles.get(n);
      if (!coefficients) {
        coefficients = new Float32Array(n);
        for (let k = 0; k < n / 2; k++) {
          coefficients[2 * k] = Math.cos(2 * Math.PI * k / n);
          coefficients[2 * k + 1] = -Math.sin(2 * Math.PI * k / n);
        }
        this.#twiddles.set(n, coefficients);
      }
      const commands = encoder.finish();
      metrics.alloc += performance.now() - started;

      started = performance.now();
      device.queue.writeBuffer(upload, 0, input);
      device.queue.writeBuffer(twiddles, 0, coefficients);
      for (const [buffer, data] of parameters) device.queue.writeBuffer(buffer, 0, data);
      if (measure) await untilAborted(device.queue.onSubmittedWorkDone(), signal);
      metrics.upload += performance.now() - started;

      started = performance.now();
      device.queue.submit([commands]);
      if (measure) await untilAborted(device.queue.onSubmittedWorkDone(), signal);
      metrics.compute += performance.now() - started;

      started = performance.now();
      const read = device.createCommandEncoder();
      read.copyBufferToBuffer(final ?? src, 0, staging, 0, bytes);
      device.queue.submit([read.finish()]);
      await untilAborted(staging.mapAsync(1), signal);
      output = new Float32Array(staging.getMappedRange().slice(0));
      staging.unmap();
      metrics.readback += performance.now() - started;
    } finally {
      started = performance.now();
      for (const buffer of buffers) buffer.destroy();
      const errors = await Promise.all([device.popErrorScope(), device.popErrorScope(), device.popErrorScope()]);
      metrics.cleanup += performance.now() - started;
      signal?.throwIfAborted();
      const error = errors.find((item) => item !== null);
      if (error) throw new Error(error.message);
    }
    return output;
  }
}
