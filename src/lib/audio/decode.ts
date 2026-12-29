import { LabSoundError, type DecodedAudio, type SourceDescriptor } from '../../contracts';
import { parseAiff } from './aiff';
import { decodeAlac } from './alac';
import { decodeFlac, type FlacFrameStats } from './flac';
import { allocateChannels, guardBytes, rangeFrames, sliceAudio, type DecodeRange, type FileExcerpt, type NativeAudio } from './pcm';
import { probeLossy, type LossyProbe } from './probe';
import { probeMp4Audio } from './probe-mp4';
import { sniffContainer } from './sniff';
import { decodeWavPack } from './wavpack';
import { parseWav } from './wav';
import { EXCERPT_MARGIN_SECONDS, EXCERPT_SECONDS } from '../compare/excerpt';
import { requireBudget } from '../memory/budget';
import { checkCancelled } from '../worker-client/checkpoint';
import { MAIN_THREAD_AUDIO_REASON } from '../worker-client/protocol';

/** `excerpt` is set when `float` holds part of the file; the descriptor describes the whole file. */
export type FileAudio = DecodedAudio & { descriptor: SourceDescriptor; excerpt?: FileExcerpt };

const LOCAL_FILE_BYTE_BUDGET = 512 * 1024 * 1024;
let localFileQueue = Promise.resolve();

/** Share one input buffer budget across pickers, keeping the slot until decode settles. */
export async function decodeLocalFile(file: Pick<File, 'size' | 'arrayBuffer'>, decode: (bytes: Uint8Array) => Promise<FileAudio> = decodeFile): Promise<FileAudio> {
  if (!Number.isSafeInteger(file.size) || file.size < 0 || file.size > LOCAL_FILE_BYTE_BUDGET) {
    throw new LabSoundError('E_TOO_LARGE', { size: file.size });
  }
  const result = localFileQueue.then(async () => decode(new Uint8Array(await file.arrayBuffer())));
  localFileQueue = result.then(() => undefined, () => undefined);
  return result;
}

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
  if (probe.trimNoteKey || encoderDelay === null || encoderPadding === null ||
      (encoderDelay === 0 && encoderPadding === 0)) {
    return untouched;
  }

  // MPEG synthesis shifts the audible range: add its latency to the
  // leading trim and subtract it from the trailing trim.
  const synthesis = probe.decoderDelay ?? 0;
  const delay = encoderDelay + synthesis;
  const padding = encoderPadding - synthesis;
  if (padding < 0) return untouched;

  // A decoder can account for synthesis latency alone. Frame counts can
  // identify this case only if no other head/tail combination also fits.
  const headTrims = synthesis ? [0, synthesis, delay] : [0, delay];
  const tailTrims = [0, padding];
  if (timestampFrames !== undefined) tailTrims.push(rawFrames - timestampFrames);
  let match: { start: number; end: number } | undefined;
  for (const head of headTrims) {
    for (const tail of tailTrims) {
      if (tail < 0 || tail > padding || frames !== rawFrames - head - tail) continue;
      const start = delay - head;
      const end = frames - (padding - tail);
      if (start >= end) continue;
      if (match && (match.start !== start || match.end !== end)) return untouched;
      match = { start, end };
    }
  }
  // A confirmed interval accounts for the declared priming whether the
  // browser removed it already or the slice below removes the remainder.
  return match ? { ...match, removed: encoderDelay > 0 } : untouched;
}

async function decodeLossy(bytes: Uint8Array, probe: LossyProbe, ctx?: BaseAudioContext, signal?: AbortSignal, range?: DecodeRange) {
  const { sampleRate, rawFrames, channels, verifiedEnd = bytes.length } = probe;
  guardBytes(bytes.length + verifiedEnd + (Math.max(rawFrames, probe.maxDecodedFrames ?? 0) + 8192) * channels * 8);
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
  const input = new Uint8Array(verifiedEnd);
  input.set(bytes.subarray(0, verifiedEnd)); // decodeAudioData detaches its argument.
  let buffer: AudioBuffer;
  try {
    buffer = await context.decodeAudioData(input.buffer);
  } catch {
    throw new LabSoundError('E_DECODE_FAILED');
  }
  if (signal) checkCancelled(signal);
  if (buffer.sampleRate !== sampleRate) throw new LabSoundError('E_DECODE_FAILED');
  if (buffer.numberOfChannels !== channels) throw new LabSoundError('E_UNSUPPORTED_LAYOUT');
  if (!buffer.length || buffer.length > rawFrames + 8192) throw new LabSoundError('E_DECODE_FAILED');
  const { start, end, removed } = trimPlan(probe, buffer.length);
  const totalFrames = end - start;
  const cut = rangeFrames(range, totalFrames, sampleRate);
  const frames = cut.frames;
  const float = allocateChannels(channels, frames, Float32Array);
  for (let c = 0; c < channels; c++) {
    const data = buffer.getChannelData(c).subarray(start + cut.start, start + cut.start + frames);
    for (const sample of data) {
      if (!Number.isFinite(sample)) throw new LabSoundError('E_DECODE_FAILED');
    }
    float[c].set(data);
  }
  const excerpt = frames < totalFrames ? { startSeconds: cut.start / sampleRate, totalSeconds: totalFrames / sampleRate } : undefined;
  return { float, frames, totalFrames, excerpt, delayRemoved: removed };
}

/** Decode at the native sample rate, without detaching or mutating the original bytes. */
export async function decodeFile(bytes: Uint8Array, ctx?: BaseAudioContext): Promise<FileAudio> {
  return decode(bytes, ctx);
}

/** Lab worker entry point. Account for caller-owned allocations alongside decode scratch. */
export async function decodeFileWithinBudget(bytes: Uint8Array, workspaceBytes: number, signal: AbortSignal, inWorker = false, range?: DecodeRange): Promise<FileAudio> {
  return decode(bytes, undefined, (estimate) => requireBudget(workspaceBytes + estimate), signal, inWorker, range);
}

/** Add the file and PCM hashes to samples decoded by one of the native parsers. */
async function describeNative<T extends NativeAudio>(bytes: Uint8Array, native: T, signal?: AbortSignal): Promise<T & FileAudio> {
  guardBytes(bytes.byteLength * 2 + native.channels * native.frames * (native.int ? 8 : 4));
  const sha = await sha256(bytes);
  if (signal) checkCancelled(signal);
  // An excerpt's samples are not the file's samples, so it gets no PCM hash.
  const pcmSha = native.excerpt ? undefined : await hashIntegers(native, bytes.byteLength);
  return {
    ...native,
    descriptor: { ...native.descriptor as SourceDescriptor, sha256: sha, ...(pcmSha && { pcmSha256: pcmSha }) },
  };
}

export type DetailedAudio = FileAudio & { int: Int32Array[]; stats: FlacFrameStats[] };

/** Decode a FLAC of the built-in library. The exact integers double its size, so they are kept only for `detail`. */
export async function decodeLibraryFlac(bytes: Uint8Array, detail: true): Promise<DetailedAudio>;
export async function decodeLibraryFlac(bytes: Uint8Array, detail: boolean): Promise<FileAudio>;
export async function decodeLibraryFlac(bytes: Uint8Array, detail: boolean): Promise<FileAudio> {
  const audio = await describeNative(bytes, decodeFlac(bytes, { stats: detail }));
  if (!detail) delete audio.int;
  return audio;
}

async function decode(bytes: Uint8Array, ctx?: BaseAudioContext, checkBytes?: (bytes: number) => void, signal?: AbortSignal, inWorker = false, range?: DecodeRange): Promise<FileAudio> {
  guardBytes(bytes.byteLength);
  checkBytes?.(bytes.byteLength * 2);
  const container = sniffContainer(bytes);
  const mp4 = container === 'mp4' ? probeMp4Audio(bytes, checkBytes) : undefined;
  const checkpoint = () => { if (signal) checkCancelled(signal); };
  let native: NativeAudio | undefined;
  const checkDecodeBytes = (estimate: number, excerptBytes?: number) => {
    try { checkBytes?.(estimate); }
    catch (error) {
      if (!range && excerptBytes !== undefined && excerptBytes < estimate &&
          error instanceof LabSoundError && error.code === 'E_TOO_LARGE') {
        checkBytes?.(excerptBytes);
        throw new LabSoundError(error.code, { ...error.params, excerptBytes });
      }
      throw error;
    }
  };
  const excerptSeconds = EXCERPT_SECONDS + 2 * EXCERPT_MARGIN_SECONDS;
  const checkPcm = (samples: number, bits: number, floating: boolean, geometry?: { frames: number; rate: number; channels: number }) => {
    const perSample = floating ? 4 : 8 + Math.ceil(bits / 8) * 2;
    const estimate = (n: number) => bytes.byteLength * 2 + n * perSample;
    const excerptSamples = geometry && Math.min(geometry.frames, excerptSeconds * geometry.rate) * geometry.channels;
    checkDecodeBytes(estimate(samples), excerptSamples === undefined ? undefined : estimate(excerptSamples));
  };
  if (container === 'wav' || container === 'rf64') native = parseWav(bytes, checkPcm, range, checkBytes);
  else if (container === 'aiff') native = parseAiff(bytes, checkPcm, range);
  else if (container === 'flac') native = decodeFlac(bytes, { range, checkBytes: checkBytes && ((estimate: number, excerptBytes?: number) =>
    checkDecodeBytes(estimate + bytes.byteLength, excerptBytes === undefined ? undefined : excerptBytes + bytes.byteLength)) });
  else if (mp4?.codec === 'alac') native = decodeAlac(bytes, mp4, (samples, bits) => checkPcm(samples, bits, false), checkpoint);
  else if (container === 'wv') native = decodeWavPack(bytes, (samples, bits) => checkPcm(samples, bits, false), checkpoint);
  else if (container === 'unknown') throw new LabSoundError('E_UNSUPPORTED_FORMAT');
  if (native) return describeNative(bytes, range && !native.excerpt ? sliceAudio(native, range) : native, signal);

  if (inWorker && (container === 'mp3' || container === 'ogg' || container === 'mp4' || container === 'webm')) {
    throw new LabSoundError('E_UNSUPPORTED_CODEC', { reason: MAIN_THREAD_AUDIO_REASON, container });
  }
  const probe = (mp4?.codec === 'aac' ? mp4 : undefined) ?? probeLossy(bytes, container);
  const decodedFrames = Math.max(probe.rawFrames, probe.maxDecodedFrames ?? 0) + 8192;
  const keptFrames = range ? Math.min(decodedFrames, Math.ceil(range.seconds * probe.sampleRate)) : decodedFrames;
  const lossyBytes = (kept: number) => bytes.byteLength * 2 + (decodedFrames + kept) * probe.channels * 4;
  checkDecodeBytes(lossyBytes(keptFrames), lossyBytes(Math.min(decodedFrames, excerptSeconds * probe.sampleRate)));
  const sha = await sha256(bytes);
  if (signal) checkCancelled(signal);
  const { codec, sampleRate, channels, encoderDelay, encoderPadding, trimNoteKey } = probe;
  const { float, frames, totalFrames, excerpt, delayRemoved } = await decodeLossy(bytes, probe, ctx, signal, range);
  const encoderTiming = (value: number | null): SourceDescriptor['encoderDelay'] => trimNoteKey
    ? { value, evidence: 'unverified', noteKey: trimNoteKey }
    : { value, evidence: value === null ? 'unavailable' : 'reported' };
  const sourceId = crypto.randomUUID();
  return {
    sourceId, float, sampleRate, channels, frames, bitsPerSample: null, ...(excerpt && { excerpt }),
    descriptor: {
      id: sourceId, origin: 'user-file', container, codec, sampleRate, channels, frames: totalFrames,
      bitsPerSample: null, durationSeconds: totalFrames / sampleRate, byteLength: bytes.length,
      encoderDelay: encoderTiming(encoderDelay),
      encoderPadding: encoderTiming(encoderPadding),
      delayRemoved, sha256: sha, valid: true,
      decoder: { name: 'Web Audio decodeAudioData', version: 'browser', path: 'offline-audio-context' },
    },
  };
}
