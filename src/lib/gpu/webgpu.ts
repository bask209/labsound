// The subset of WebGPU used by the compute engine. Keeping this local also
// lets the same entry points load in Node and browsers without WebGPU.
export interface Buffer {
  destroy(): void;
  mapAsync(mode: number): Promise<void>;
  getMappedRange(): ArrayBuffer;
  unmap(): void;
}
interface Pipeline {
  getBindGroupLayout(index: number): object;
}
interface Pass {
  setPipeline(pipeline: Pipeline): void;
  setBindGroup(index: number, group: object): void;
  dispatchWorkgroups(x: number, y: number): void;
  end(): void;
}
interface Encoder {
  beginComputePass(): Pass;
  copyBufferToBuffer(from: Buffer, fromOffset: number, to: Buffer, toOffset: number, size: number): void;
  finish(): object;
}
export interface Limits {
  maxBufferSize: number;
  maxStorageBufferBindingSize: number;
  maxComputeWorkgroupsPerDimension: number;
  maxComputeInvocationsPerWorkgroup: number;
  maxComputeWorkgroupSizeX: number;
  maxComputeWorkgroupStorageSize: number;
}
export interface Device {
  readonly limits: Limits;
  readonly lost: Promise<unknown>;
  readonly queue: {
    writeBuffer(buffer: Buffer, offset: number, data: ArrayBufferView): void;
    submit(commands: object[]): void;
    onSubmittedWorkDone(): Promise<void>;
  };
  createBuffer(descriptor: { size: number; usage: number }): Buffer;
  createShaderModule(descriptor: { code: string }): object;
  createComputePipelineAsync(descriptor: {
    layout: 'auto';
    compute: { module: object; entryPoint: string };
  }): Promise<Pipeline>;
  createBindGroup(descriptor: {
    layout: object;
    entries: { binding: number; resource: { buffer: Buffer } }[];
  }): object;
  createCommandEncoder(): Encoder;
  pushErrorScope(filter: 'validation' | 'out-of-memory' | 'internal'): void;
  popErrorScope(): Promise<{ message: string } | null>;
  destroy(): void;
}
export interface AdapterInfo {
  architecture?: string;
  device?: string;
  vendor?: string;
  description?: string;
  isFallbackAdapter?: boolean;
}
export interface Adapter {
  readonly info?: AdapterInfo;
  readonly isFallbackAdapter?: boolean;
  readonly limits?: Limits;
  requestDevice(): Promise<Device>;
}
export interface BrowserGpu {
  requestAdapter(): Promise<Adapter | null>;
}
export function browserGpu(): BrowserGpu | undefined {
  if (globalThis.isSecureContext !== true) return;
  return (globalThis.navigator as (Navigator & { gpu?: BrowserGpu }) | undefined)?.gpu;
}
export const usage = {
  mapRead: 0x01,
  copySrc: 0x04,
  copyDst: 0x08,
  uniform: 0x40,
  storage: 0x80,
};
