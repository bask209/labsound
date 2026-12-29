import { LabSoundError } from '../../contracts';
import { boundedEnd, guardBytes, markExcerpt, rangeFrames, readPcm, tag, viewOf, type DecodeRange, type NativeAudio } from './pcm';

function chunkId(bytes: Uint8Array, offset: number): string {
  return String.fromCharCode(bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]);
}

export function parseWav(bytes: Uint8Array, checkPcm?: (samples: number, bits: number, floating: boolean, geometry: { frames: number; rate: number; channels: number }) => void, range?: DecodeRange, checkMetadata?: (bytes: number) => void): NativeAudio {
  guardBytes(bytes.byteLength);
  if (bytes.length < 12) throw new LabSoundError('E_TRUNCATED');
  const rf64 = tag(bytes, 0, 'RF64');
  if ((!rf64 && !tag(bytes, 0, 'RIFF')) || !tag(bytes, 8, 'WAVE')) {
    throw new LabSoundError('E_CORRUPT_HEADER');
  }
  const view = viewOf(bytes);
  const u32 = (offset: number) => view.getUint32(offset, true);
  const u64 = (offset: number) => {
    const value = Number(view.getBigUint64(offset, true));
    guardBytes(value);
    return value;
  };
  let pos = 12;
  let end = rf64 ? bytes.length : boundedEnd(8, u32(4), bytes.length);
  if (end < pos) throw new LabSoundError('E_CORRUPT_HEADER');
  let dataSize: number | undefined;
  let frameCount = 0;
  const largeChunks = new Map<string, { sizes: number[]; index: number }>();
  if (rf64) {
    boundedEnd(pos, 8, end);
    if (u32(4) !== 0xffffffff || !tag(bytes, pos, 'ds64') || u32(pos + 4) < 28) {
      throw new LabSoundError('E_CORRUPT_HEADER');
    }
    const size = u32(pos + 4);
    const dsEnd = boundedEnd(pos + 8, size, end);
    end = boundedEnd(8, u64(pos + 8), bytes.length);
    dataSize = u64(pos + 16);
    frameCount = u64(pos + 24);
    const entriesEnd = boundedEnd(pos + 36, u32(pos + 32) * 12, dsEnd);
    const metadata = u32(pos + 32) * 128;
    guardBytes(bytes.length + metadata);
    checkMetadata?.(bytes.length * 2 + metadata);
    for (let entry = pos + 36; entry < entriesEnd; entry += 12) {
      const id = chunkId(bytes, entry);
      const sizes = largeChunks.get(id) ?? { sizes: [], index: 0 };
      sizes.sizes.push(u64(entry + 4));
      largeChunks.set(id, sizes);
    }
    pos = boundedEnd(dsEnd, size % 2, end);
  }

  let fmt: { offset: number; size: number } | undefined;
  let data: { offset: number; size: number } | undefined;
  while (pos < end) {
    const start = boundedEnd(pos, 8, end);
    const id = chunkId(bytes, pos);
    let size = u32(pos + 4);
    if (rf64 && size === 0xffffffff) {
      const table = largeChunks.get(id);
      const declared = id === 'data' && !data ? dataSize : table?.sizes[table.index++];
      if (declared === undefined) throw new LabSoundError('E_CORRUPT_HEADER');
      size = declared;
    }
    const chunkEnd = boundedEnd(start, size, end);
    if (id === 'fmt ') {
      if (fmt) throw new LabSoundError('E_CORRUPT_HEADER');
      fmt = { offset: start, size };
    } else if (id === 'data') {
      if (data || (dataSize !== undefined && size !== dataSize)) throw new LabSoundError('E_CORRUPT_HEADER');
      data = { offset: start, size };
    }
    pos = boundedEnd(chunkEnd, size % 2, end);
  }
  if (!fmt || fmt.size < 16 || !data) throw new LabSoundError('E_CORRUPT_HEADER');

  const p = fmt.offset;
  const u16 = (offset: number) => view.getUint16(p + offset, true);
  let format = u16(0);
  const channels = u16(2);
  const rate = u32(p + 4);
  const blockAlign = u16(12);
  const storageBits = u16(14);
  let bits = storageBits;
  let channelMask = 0;
  if (format === 0xfffe) {
    if (fmt.size < 40 || u16(16) < 22 || 18 + u16(16) > fmt.size) {
      throw new LabSoundError('E_CORRUPT_HEADER');
    }
    bits = u16(18);
    channelMask = u32(p + 20);
    let speakers = 0;
    for (let m = channelMask; m !== 0; m >>>= 1) speakers += m & 1;
    if (channelMask && speakers !== channels) throw new LabSoundError('E_UNSUPPORTED_LAYOUT');
    format = u32(p + 24);
    if (!tag(bytes, p + 28, '\x00\x00\x10\x00\x80\x00\x00\xaa\x00\x38\x9b\x71')) {
      throw new LabSoundError('E_UNSUPPORTED_CODEC');
    }
  }
  if (format !== 1 && format !== 3) throw new LabSoundError('E_UNSUPPORTED_CODEC');
  const floating = format === 3;
  if (floating ? ![32, 64].includes(bits) || bits !== storageBits
    : ![8, 16, 24, 32].includes(storageBits) || bits < 1 || bits > storageBits) {
    throw new LabSoundError('E_UNSUPPORTED_BIT_DEPTH');
  }
  if (channels < 1 || channels > 32) throw new LabSoundError('E_UNSUPPORTED_LAYOUT');
  if (!rate || blockAlign !== channels * storageBits / 8 || u32(p + 8) !== rate * blockAlign) {
    throw new LabSoundError('E_CORRUPT_HEADER');
  }
  if (data.size % blockAlign) throw new LabSoundError('E_TRUNCATED');
  const frames = data.size / blockAlign;
  if (frameCount && frameCount !== frames) throw new LabSoundError('E_CORRUPT_HEADER');
  const cut = rangeFrames(range, frames, rate);
  checkPcm?.(cut.frames * channels, bits, floating, { frames, rate, channels });
  const audio = markExcerpt(readPcm(bytes, rf64 ? 'rf64' : 'wav', data.offset + cut.start * blockAlign, cut.frames, {
    channels, rate, bits, storageBits, floating, littleEndian: true, unsigned8: true,
  }), cut.start, frames);
  if (channelMask) audio.channelMask = channelMask;
  return audio;
}
