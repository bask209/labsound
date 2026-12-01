import { createEncoder } from 'wasm-media-encoders';
import { LabSoundError } from '../contracts';
import { flacSession } from '../lib/encode/flac';
import type { CodecCapability, EncodeSession, WorkerReply, WorkerRequest } from '../lib/encode/types';
import { nativeCapability, webCodecsSession } from '../lib/encode/webcodecs';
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

async function probe(): Promise<CodecCapability[]> {
  const native = await Promise.all([nativeCapability('opus'), nativeCapability('aac')]);
  return [
    { codec: 'mp3', supported: typeof WebAssembly !== 'undefined', backend: 'wasm' },
    { codec: 'vorbis', supported: typeof WebAssembly !== 'undefined', backend: 'wasm' },
    ...native,
    { codec: 'flac', supported: true, backend: 'typescript' },
  ];
}

scope.onmessage = async ({ data }: MessageEvent<WorkerRequest>) => {
  try {
    switch (data.kind) {
      case 'probe':
        reply({ kind: 'capabilities', codecs: await probe() });
        break;
      case 'start': {
        const { spec, format } = data;
        if (spec.codec === 'mp3' || spec.codec === 'vorbis') {
          session = wasmSession(await wasmEncoder(spec.codec), format, spec);
        } else if (spec.codec === 'opus' || spec.codec === 'aac') {
          session = await webCodecsSession(format, { ...spec, codec: spec.codec });
        } else if (spec.codec === 'flac') {
          session = flacSession(format, spec);
        } else {
          throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec: spec.codec });
        }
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
