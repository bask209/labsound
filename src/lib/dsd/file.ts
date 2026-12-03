/**
 * A visitor's own DSF/DFF file → filtered PCM for the Audio Lab. The header is parsed here (cheap); the
 * decimation runs in a worker. The descriptor keeps the native one-bit facts (rate in Hz of the 1-bit stream,
 * 1 bit per sample, native one-bit sample count); the PCM handed to analysis and playback is 88.2 kHz Float32 at the engine's documented gain
 * (0 dB DSD = 50 % modulation → −12 dBFS). Everything stays on the device.
 */
import { LabSoundError, type SourceDescriptor } from '../../contracts/index.ts';
import type { FileAudio } from '../audio/decode.ts';
import { estimateDecodeBytes, requireBudget } from '../memory/budget';
import { checkCancelled } from '../worker-client/checkpoint';
import { parseDff, parseDsf } from './index.ts';

export const DSD_PCM_RATE = 88200;
/** Longest DSD file the lab converts, in seconds (stereo 88.2 kHz Float32 PCM stays near 130 MB). */
export const DSD_MAX_SECONDS = 180;

export function isDsd(bytes: Uint8Array): 'dsf' | 'dff' | null {
  const tag = (o: number, s: string) => bytes.length >= o + 4 && String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]) === s;
  if (tag(0, 'DSD ')) return 'dsf';
  if (tag(0, 'FRM8') && tag(12, 'DSD ')) return 'dff';
  return null;
}

async function sha256(bytes: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function decodeDsdFile(bytes: Uint8Array, container: 'dsf' | 'dff'): Promise<FileAudio> {
  return decodeDsd(bytes, container);
}

export async function decodeDsdFileWithinBudget(bytes: Uint8Array, container: 'dsf' | 'dff', workspaceBytes: number, signal: AbortSignal): Promise<FileAudio> {
  return decodeDsd(bytes, container, signal, workspaceBytes);
}

async function decodeDsd(bytes: Uint8Array, container: 'dsf' | 'dff', signal?: AbortSignal, workspaceBytes = 0): Promise<FileAudio> {
  if (signal) checkCancelled(signal);
  requireBudget(workspaceBytes + bytes.byteLength * 2);
  const info = container === 'dff' ? parseDff(bytes) : parseDsf(bytes);
  if (info.channels < 1 || info.channels > 2) throw new LabSoundError('E_UNSUPPORTED_LAYOUT');
  if (info.durationSeconds > DSD_MAX_SECONDS) throw new LabSoundError('E_TOO_LARGE');
  requireBudget(estimateDecodeBytes({ ...info, codec: 'dsd', byteLength: bytes.length, workspaceBytes }));
  // Hash first, then hand the worker one owned copy by transfer (no second structured clone).
  const hash = await sha256(bytes);
  if (signal) checkCancelled(signal);
  const owned = bytes.slice();
  const worker = new Worker(new URL('./convert.worker.ts', import.meta.url), { type: 'module' });
  const out = await new Promise<{ channels: Float32Array[]; ms: number }>((ok, bad) => {
    const close = () => { worker.terminate(); signal?.removeEventListener('abort', abort); };
    const abort = () => { close(); bad(new LabSoundError('E_CANCELLED')); };
    worker.onmessage = (e) => { close(); e.data.ok ? ok(e.data) : bad(new LabSoundError(e.data.code ?? 'E_DECODE_FAILED')); };
    const failed = () => { close(); bad(new LabSoundError('E_DECODE_FAILED')); };
    worker.onerror = failed;
    worker.onmessageerror = failed;
    signal?.addEventListener('abort', abort, { once: true });
    try { worker.postMessage({ bytes: owned, container, rate: DSD_PCM_RATE }, [owned.buffer]); }
    catch { close(); bad(new LabSoundError('E_DECODE_FAILED')); }
  });
  const frames = out.channels[0].length, id = crypto.randomUUID();
  const descriptor: SourceDescriptor = {
    id, origin: 'user-file', container, codec: 'dsd', sampleRate: info.sampleRate, channels: info.channels,
    bitsPerSample: 1, frames: info.sampleCount, durationSeconds: info.durationSeconds, byteLength: bytes.length,
    encoderDelay: { value: null, evidence: 'unavailable' }, encoderPadding: { value: null, evidence: 'unavailable' },
    delayRemoved: false, decoder: { name: 'LabSound DSD→PCM (labsound.dsd.decimate@1)', version: '1', path: 'ts-native' },
    sha256: hash, valid: true,
  };
  return { sourceId: id, sampleRate: DSD_PCM_RATE, channels: info.channels, frames, float: out.channels, bitsPerSample: null, descriptor };
}
