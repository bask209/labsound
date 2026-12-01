import { createEncoder } from 'wasm-media-encoders';
import { LabSoundError } from '../contracts';
import type { CodecCapability, EncodeSession, WorkerReply, WorkerRequest } from '../lib/encode/types';
import { wasmSession, type WasmCodec } from '../lib/encode/wasm';

const scope = self as unknown as DedicatedWorkerGlobalScope;
const reply = (data: WorkerReply, transfer: Transferable[] = []) => scope.postMessage(data, transfer);
let session: EncodeSession | undefined;

async function wasmEncoder(codec: WasmCodec) {
  const { default: url } = codec === 'mp3'
    ? await import('wasm-media-encoders/wasm/mp3?url')
    : await import('wasm-media-encoders/wasm/ogg?url');
  const response = await fetch(url);
  if (!response.ok) throw new LabSoundError('E_INTERNAL', { codec });
  return createEncoder(codec === 'mp3' ? 'audio/mpeg' : 'audio/ogg', await response.arrayBuffer());
}

function probe(): CodecCapability[] {
  return [
    { codec: 'mp3', supported: typeof WebAssembly !== 'undefined', backend: 'wasm' },
    { codec: 'vorbis', supported: typeof WebAssembly !== 'undefined', backend: 'wasm' },
    { codec: 'opus', supported: false, backend: 'webcodecs', reason: 'config-unsupported' },
    { codec: 'aac', supported: false, backend: 'webcodecs', reason: 'config-unsupported' },
    { codec: 'flac', supported: false, backend: 'typescript', reason: 'config-unsupported' },
  ];
}

scope.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    switch (data.kind) {
      case 'probe':
        reply({ kind: 'capabilities', codecs: probe() });
        break;
      case 'start': {
        const { spec, format } = data;
        if (spec.codec !== 'mp3' && spec.codec !== 'vorbis') {
          throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec: spec.codec });
        }
        session = wasmSession(await wasmEncoder(spec.codec), format, spec);
        reply({ kind: 'ready' });
        break;
      }
      case 'chunk':
        if (!session) throw new LabSoundError('E_INTERNAL');
        for (const channel of data.channels) {
          for (const sample of channel) {
            if (!Number.isFinite(sample)) throw new LabSoundError('E_CORRUPT_HEADER');
          }
        }
        await session.push(data.channels);
        reply({ kind: 'ready' });
        break;
      case 'finish': {
        if (!session) throw new LabSoundError('E_INTERNAL');
        const result = await session.finish();
        reply({ kind: 'done', result }, [result.bytes.buffer as ArrayBuffer]);
        break;
      }
    }
  } catch (error) {
    reply(error instanceof LabSoundError
      ? { kind: 'error', code: error.code, params: error.params }
      : { kind: 'error', code: 'E_INTERNAL', params: {} });
  }
};
