import { LabSoundError, type DecodedAudio, type SourceDescriptor } from '../../contracts';

export type NativeAudio = DecodedAudio & { descriptor: Partial<SourceDescriptor> };
export const MAX_BYTES = 2 ** 31;

export function guardBytes(bytes: number): void {
  if (!Number.isSafeInteger(bytes) || bytes < 0 || bytes >= MAX_BYTES) {
    throw new LabSoundError('E_TOO_LARGE');
  }
}

export function boundedEnd(start: number, size: number, limit: number): number {
  if (!Number.isSafeInteger(size) || size < 0 || size > limit - start) {
    throw new LabSoundError('E_TRUNCATED');
  }
  return start + size;
}

export function allocateChannels<T extends Float32Array | Int32Array>(
  channels: number,
  frames: number,
  ArrayType: new (length: number) => T,
): T[] {
  guardBytes(channels * frames * 4);
  try {
    return Array.from({ length: channels }, () => new ArrayType(frames));
  } catch (error) {
    if (error instanceof RangeError) throw new LabSoundError('E_TOO_LARGE');
    throw error;
  }
}

export function nativeAudio(
  bytes: Uint8Array,
  container: SourceDescriptor['container'],
  sampleRate: number,
  bitsPerSample: number,
  float: Float32Array[],
  int?: Int32Array[],
): NativeAudio {
  const sourceId = crypto.randomUUID();
  const channels = float.length;
  const frames = float[0].length;
  return {
    sourceId, sampleRate, channels, frames, bitsPerSample, float, ...(int && { int }),
    descriptor: {
      id: sourceId, origin: 'user-file', container,
      codec: container === 'flac' ? 'flac' : int ? 'pcm_int' : 'pcm_float',
      sampleRate, bitsPerSample, channels, frames, durationSeconds: frames / sampleRate,
      byteLength: bytes.length, delayRemoved: false,
      encoderDelay: { value: null, evidence: 'unavailable' },
      encoderPadding: { value: null, evidence: 'unavailable' },
      decoder: { name: 'LabSound', version: '1', path: 'ts-native' }, valid: true,
    },
  };
}

export function tag(bytes: Uint8Array, offset: number, value: string): boolean {
  if (offset < 0 || offset + value.length > bytes.length) return false;
  for (let i = 0; i < value.length; i++) {
    if (bytes[offset + i] !== value.charCodeAt(i)) return false;
  }
  return true;
}

export function viewOf(bytes: Uint8Array): DataView<ArrayBufferLike> {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

interface PcmFormat {
  channels: number;
  rate: number;
  bits: number;
  storageBits: number;
  floating: boolean;
  littleEndian: boolean;
  unsigned8: boolean;
}

export function readPcm(
  bytes: Uint8Array, container: 'wav' | 'rf64' | 'aiff', start: number, frames: number,
  { channels, rate, bits, storageBits, floating, littleEndian, unsigned8 }: PcmFormat,
): NativeAudio {
  const stride = storageBits / 8;
  boundedEnd(start, frames * stride * channels, bytes.length);
  guardBytes(bytes.byteLength + channels * frames * (floating ? 4 : 8));
  const float = allocateChannels(channels, frames, Float32Array);
  const int = floating ? undefined : allocateChannels(channels, frames, Int32Array);
  const view = viewOf(bytes);
  const scale = 2 ** (1 - bits);
  const lowBits = 2 ** (storageBits - bits);
  let pos = start;
  for (let frame = 0; frame < frames; frame++) {
    for (let c = 0; c < channels; c++, pos += stride) {
      if (int) {
        let sample: number;
        if (stride === 1) sample = unsigned8 ? view.getUint8(pos) - 128 : view.getInt8(pos);
        else if (stride === 2) sample = view.getInt16(pos, littleEndian);
        else if (stride === 4) sample = view.getInt32(pos, littleEndian);
        else if (littleEndian) sample = view.getInt16(pos + 1, true) * 256 + bytes[pos];
        else sample = view.getInt16(pos) * 256 + bytes[pos + 2];
        const value = Math.floor(sample / lowBits);
        int[c][frame] = value;
        float[c][frame] = value * scale;
      } else {
        const value = stride === 4 ? view.getFloat32(pos, littleEndian) : view.getFloat64(pos, littleEndian);
        const rounded = Math.fround(value);
        if (!Number.isFinite(rounded)) throw new LabSoundError('E_DECODE_FAILED');
        float[c][frame] = rounded;
      }
    }
  }
  return nativeAudio(bytes, container, rate, bits, float, int);
}
