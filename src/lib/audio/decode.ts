import { LabSoundError, type DecodedAudio, type SourceDescriptor } from '../../contracts';
import { parseAiff } from './aiff';
import { decodeFlac } from './flac';
import { allocateChannels, guardBytes, type NativeAudio } from './pcm';
import { probeLossy, type LossyProbe } from './probe';
import { sniffContainer } from './sniff';
import { parseWav } from './wav';

export type FileAudio = DecodedAudio & { descriptor: SourceDescriptor };

async function sha256(bytes: Uint8Array): Promise<string> {
  guardBytes(bytes.byteLength * 2);
  const data = bytes.buffer instanceof ArrayBuffer
    ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    : Uint8Array.from(bytes);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function hashIntegers(audio: NativeAudio, sourceBytes: number): Promise<string | undefined> {
  if (!audio.int || !audio.bitsPerSample) return;
  const width = Math.ceil(audio.bitsPerSample / 8);
  const length = audio.frames * audio.channels * width;
  guardBytes(sourceBytes + audio.frames * audio.channels * 8 + length * 2);
  const pcm = new Uint8Array(length);
  let offset = 0;
  for (let f = 0; f < audio.frames; f++) {
    for (let c = 0; c < audio.channels; c++) {
      let sample = audio.int[c][f];
      for (let i = 0; i < width; i++, sample >>= 8) pcm[offset++] = sample & 255;
    }
  }
  return sha256(pcm);
}

function trimPlan(probe: LossyProbe, frames: number): { start: number; end: number; removed: boolean } {
  const { rawFrames, timestampFrames, encoderDelay, encoderPadding } = probe;
  const untouched = { start: 0, end: frames, removed: false };
  if (encoderDelay === null || encoderPadding === null || !encoderDelay && !encoderPadding) return untouched;

  // Raw MPEG decoder output includes synthesis latency. FFmpeg/LAME conventions
  // account for it by moving part of the encoder's tail padding to the front.
  const synthesis = probe.decoderDelay ?? 0;
  const delay = encoderDelay + synthesis;
  const padding = encoderPadding - synthesis;
  if (frames === rawFrames - encoderDelay - encoderPadding && delay + padding > 0) {
    return { ...untouched, removed: true };
  }
  if (padding < 0) return untouched;

  const candidates = new Map<string, [number, number]>();
  const tailTrims = [0, padding];
  if (timestampFrames !== undefined) tailTrims.push(rawFrames - timestampFrames);
  for (const head of [0, delay]) {
    for (const tail of tailTrims) {
      if (tail >= 0 && tail <= padding && frames === rawFrames - head - tail) {
        const start = delay - head;
        const end = frames - padding + tail;
        if (start < end) candidates.set(`${start}:${end}`, [start, end]);
      }
    }
  }
  if (candidates.size !== 1) return untouched;
  const [start, end] = candidates.values().next().value!;
  return { start, end, removed: true };
}

async function decodeLossy(bytes: Uint8Array, probe: LossyProbe, ctx?: BaseAudioContext) {
  const { sampleRate, rawFrames, channels } = probe;
  guardBytes(bytes.length * 2 + (Math.max(rawFrames, probe.maxDecodedFrames ?? 0) + 8192) * channels * 8);
  const globals = globalThis as typeof globalThis & { webkitOfflineAudioContext?: typeof OfflineAudioContext };
  const Offline = globals.OfflineAudioContext ?? globals.webkitOfflineAudioContext;
  if (!Offline) throw new LabSoundError('E_NO_AUDIO_CONTEXT');
  let context: OfflineAudioContext;
  try {
    context = ctx instanceof Offline && ctx.sampleRate === sampleRate
      ? ctx : new Offline(channels, 1, sampleRate);
  } catch {
    throw new LabSoundError('E_NO_AUDIO_CONTEXT', { sampleRate });
  }
  if (context.sampleRate !== sampleRate) throw new LabSoundError('E_DECODE_FAILED');
  const input = new Uint8Array(bytes.length);
  input.set(bytes); // decodeAudioData detaches its argument.
  let buffer: AudioBuffer;
  try {
    buffer = await context.decodeAudioData(input.buffer);
  } catch {
    throw new LabSoundError('E_DECODE_FAILED');
  }
  if (buffer.sampleRate !== sampleRate) throw new LabSoundError('E_DECODE_FAILED');
  if (buffer.numberOfChannels !== channels) throw new LabSoundError('E_UNSUPPORTED_LAYOUT');
  if (!buffer.length || buffer.length > rawFrames + 8192) throw new LabSoundError('E_DECODE_FAILED');
  const { start, end, removed } = trimPlan(probe, buffer.length);
  const frames = end - start;
  const float = allocateChannels(channels, frames, Float32Array);
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c).subarray(start, end);
    for (const sample of data) {
      if (!Number.isFinite(sample)) throw new LabSoundError('E_DECODE_FAILED');
    }
    float[c].set(data);
  }
  return { float, frames, delayRemoved: removed };
}

/** Decode at the native sample rate, without detaching or mutating the original bytes. */
export async function decodeFile(bytes: Uint8Array, ctx?: BaseAudioContext): Promise<FileAudio> {
  guardBytes(bytes.byteLength);
  const container = sniffContainer(bytes);
  let native: NativeAudio | undefined;
  if (container === 'wav' || container === 'rf64') native = parseWav(bytes);
  else if (container === 'aiff') native = parseAiff(bytes);
  else if (container === 'flac') native = decodeFlac(bytes);
  else if (container === 'unknown') throw new LabSoundError('E_UNSUPPORTED_FORMAT');
  if (native) {
    guardBytes(bytes.byteLength * 2 + native.channels * native.frames * (native.int ? 8 : 4));
    const sha = await sha256(bytes);
    const pcmSha = await hashIntegers(native, bytes.byteLength);
    return {
      ...native,
      descriptor: { ...native.descriptor as SourceDescriptor, sha256: sha, ...(pcmSha && { pcmSha256: pcmSha }) },
    };
  }

  const probe = probeLossy(bytes, container);
  const sha = await sha256(bytes);
  const { codec, sampleRate, channels, encoderDelay, encoderPadding } = probe;
  const { float, frames, delayRemoved } = await decodeLossy(bytes, probe, ctx);
  const sourceId = crypto.randomUUID();
  return {
    sourceId, float, sampleRate, channels, frames, bitsPerSample: null,
    descriptor: {
      id: sourceId, origin: 'user-file', container, codec, sampleRate, channels, frames,
      bitsPerSample: null, durationSeconds: frames / sampleRate, byteLength: bytes.length,
      encoderDelay: { value: encoderDelay, evidence: encoderDelay === null ? 'unavailable' : 'reported' },
      encoderPadding: { value: encoderPadding, evidence: encoderPadding === null ? 'unavailable' : 'reported' },
      delayRemoved, sha256: sha, valid: true,
      decoder: { name: 'Web Audio decodeAudioData', version: 'browser', path: 'offline-audio-context' },
    },
  };
}
