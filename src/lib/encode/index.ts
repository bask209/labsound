import { LabSoundError } from '../../contracts';
import { MAX_ENCODE_BYTES } from './bytes';
import type {
  CodecCapability, EncodeInput, EncodeOptions, EncodeSpec, EncodedVariant, WorkerReply, WorkerRequest,
} from './types';

export type { CodecCapability, EncodeCodec, EncodeInput, EncodeOptions, EncodeSpec, EncodedVariant } from './types';

const CHUNK_FRAMES = 4096;

function startWorker(): Worker {
  return new Worker(new URL('../../workers/encode.worker.ts', import.meta.url), { type: 'module' });
}

export async function capabilities(): Promise<CodecCapability[]> {
  const unavailable: CodecCapability[] = [
    { codec: 'mp3', supported: false, backend: 'wasm', reason: 'worker-unavailable' },
    { codec: 'vorbis', supported: false, backend: 'wasm', reason: 'worker-unavailable' },
    { codec: 'opus', supported: false, backend: 'webcodecs', reason: 'worker-unavailable' },
    { codec: 'aac', supported: false, backend: 'webcodecs', reason: 'worker-unavailable' },
    { codec: 'flac', supported: false, backend: 'typescript', reason: 'worker-unavailable' },
  ];
  if (typeof Worker === 'undefined') return unavailable;
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = startWorker();
    } catch {
      resolve(unavailable);
      return;
    }
    const failed = () => close(unavailable.map((codec) => ({ ...codec, reason: 'probe-failed' })));
    const timeout = setTimeout(failed, 5000);
    function close(result: CodecCapability[]) {
      clearTimeout(timeout);
      worker.terminate();
      resolve(result);
    }
    worker.onerror = failed;
    worker.onmessageerror = failed;
    worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      if (data.kind === 'capabilities') close(data.codecs);
      else failed();
    };
    worker.postMessage({ kind: 'probe' } satisfies WorkerRequest);
  });
}

export async function encodeVariant(
  input: EncodeInput, spec: EncodeSpec, options: EncodeOptions = {},
): Promise<EncodedVariant> {
  const { channels, sampleRate } = input;
  const { signal, onProgress } = options;
  if (signal?.aborted) throw new LabSoundError('E_CANCELLED');
  if (!Number.isSafeInteger(sampleRate) || sampleRate <= 0) throw new LabSoundError('E_UNSUPPORTED_FORMAT');
  if (!channels.length || channels.length > 8) throw new LabSoundError('E_UNSUPPORTED_LAYOUT');
  const frames = channels[0].length;
  if (!frames || channels.some((channel) => !(channel instanceof Float32Array) || channel.length !== frames)) {
    throw new LabSoundError('E_UNSUPPORTED_FORMAT');
  }
  if (frames * channels.length * 4 > MAX_ENCODE_BYTES) throw new LabSoundError('E_TOO_LARGE');
  if (typeof Worker === 'undefined') throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec: spec.codec });

  return new Promise((resolve, reject) => {
    const worker = startWorker();
    let offset = 0;
    const close = () => {
      worker.terminate();
      signal?.removeEventListener('abort', abort);
    };
    const fail = (error: unknown) => {
      close();
      reject(error);
    };
    const abort = () => fail(new LabSoundError('E_CANCELLED'));
    signal?.addEventListener('abort', abort, { once: true });
    worker.onerror = () => fail(new LabSoundError('E_INTERNAL', { codec: spec.codec }));
    worker.onmessageerror = () => fail(new LabSoundError('E_INTERNAL', { codec: spec.codec }));
    worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      if (signal?.aborted) return;
      try {
        if (data.kind === 'error') {
          fail(new LabSoundError(data.code, data.params));
        } else if (data.kind === 'done') {
          onProgress?.(1);
          if (signal?.aborted) return;
          close();
          resolve(data.result);
        } else if (data.kind === 'ready') {
          onProgress?.(offset / (frames + 1));
          if (signal?.aborted) return;
          if (offset === frames) {
            worker.postMessage({ kind: 'finish' } satisfies WorkerRequest);
          } else {
            const end = Math.min(frames, offset + CHUNK_FRAMES);
            const chunk = channels.map((channel) => channel.slice(offset, end));
            offset = end;
            worker.postMessage({ kind: 'chunk', channels: chunk } satisfies WorkerRequest, chunk.map((c) => c.buffer));
          }
        }
      } catch (error) {
        fail(error);
      }
    };
    try {
      worker.postMessage({
        kind: 'start', format: { channels: channels.length, sampleRate, frames }, spec,
      } satisfies WorkerRequest);
    } catch (error) {
      fail(error);
    }
  });
}
