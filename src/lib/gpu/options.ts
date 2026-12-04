export type GpuBackend = 'auto' | 'gpu' | 'cpu';

export interface GpuMetrics {
  backend: 'gpu' | 'cpu';
  adapter?: string;
  softwareAdapter?: boolean;
  fallback?: string;
  init: number;
  compile: number;
  alloc: number;
  upload: number;
  compute: number;
  readback: number;
  cleanup: number;
  cpu: number;
  total: number;
}

export interface GpuOptions {
  backend?: GpuBackend;
  signal?: AbortSignal;
  onMetrics?: (metrics: GpuMetrics) => void;
  /** Avoid queue timing fences when the caller only needs the selected backend. */
  measurePhases?: boolean;
}

export function untilAborted<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return promise;
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) abort();
    void promise.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

export async function yieldTask(signal?: AbortSignal): Promise<void> {
  if (!signal) return;
  signal.throwIfAborted();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  signal.throwIfAborted();
}

export class CpuRequired extends Error {}
