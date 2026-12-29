import { LabSoundError } from '../../contracts';
import { boundedEnd, guardBytes, markExcerpt, rangeFrames, readPcm, tag, viewOf, type DecodeRange, type NativeAudio } from './pcm';

function extendedRate(view: DataView<ArrayBufferLike>, pos: number): number {
  const exponent = view.getUint16(pos);
  const high = view.getUint32(pos + 2);
  const low = view.getUint32(pos + 6);
  if (exponent === 0 || exponent >= 0x7fff || high < 0x80000000) {
    throw new LabSoundError('E_CORRUPT_HEADER');
  }
  const rate = (high / 2 ** 31 + low / 2 ** 63) * 2 ** (exponent - 16383);
  if (!Number.isFinite(rate) || rate < 1 || rate > 0x7fffffff) {
    throw new LabSoundError('E_CORRUPT_HEADER');
  }
  return rate;
}

export function parseAiff(bytes: Uint8Array, checkPcm?: (samples: number, bits: number, floating: boolean, geometry: { frames: number; rate: number; channels: number }) => void, range?: DecodeRange): NativeAudio {
  guardBytes(bytes.byteLength);
  if (bytes.length < 12) throw new LabSoundError('E_TRUNCATED');
  const aifc = tag(bytes, 8, 'AIFC');
  if (!tag(bytes, 0, 'FORM') || (!aifc && !tag(bytes, 8, 'AIFF'))) {
    throw new LabSoundError('E_CORRUPT_HEADER');
  }
  const view = viewOf(bytes);
  const end = boundedEnd(8, view.getUint32(4), bytes.length);
  let comm: number | undefined;
  let sound: { start: number; end: number } | undefined;
  for (let pos = 12; pos < end;) {
    const start = boundedEnd(pos, 8, end);
    const size = view.getUint32(pos + 4);
    const chunkEnd = boundedEnd(start, size, end);
    if (tag(bytes, pos, 'COMM')) {
      if (comm !== undefined || size < (aifc ? 22 : 18)) throw new LabSoundError('E_CORRUPT_HEADER');
      comm = start;
    } else if (tag(bytes, pos, 'SSND')) {
      if (sound || size < 8) throw new LabSoundError('E_CORRUPT_HEADER');
      sound = { start: boundedEnd(start + 8, view.getUint32(start), chunkEnd), end: chunkEnd };
    }
    pos = boundedEnd(chunkEnd, size % 2, end);
  }
  if (comm === undefined) throw new LabSoundError('E_CORRUPT_HEADER');
  const channels = view.getUint16(comm);
  const frames = view.getUint32(comm + 2);
  const bits = view.getUint16(comm + 6);
  const rate = extendedRate(view, comm + 8);
  const littleEndian = aifc && tag(bytes, comm + 18, 'sowt');
  const floating = aifc && (tag(bytes, comm + 18, 'fl32') || tag(bytes, comm + 18, 'FL32'));
  if (aifc && !littleEndian && !floating && !tag(bytes, comm + 18, 'NONE')) {
    throw new LabSoundError('E_UNSUPPORTED_CODEC');
  }
  if (bits < 1 || bits > 32 || (floating && bits !== 32)) throw new LabSoundError('E_UNSUPPORTED_BIT_DEPTH');
  if (channels < 1 || channels > 32) throw new LabSoundError('E_UNSUPPORTED_LAYOUT');
  if (!sound && frames) throw new LabSoundError('E_CORRUPT_HEADER');
  const storageBits = Math.ceil(bits / 8) * 8;
  const start = sound?.start ?? end;
  boundedEnd(start, frames * channels * storageBits / 8, sound?.end ?? end);
  const cut = rangeFrames(range, frames, rate);
  guardBytes(bytes.length + cut.frames * channels * (floating ? 4 : 8));
  checkPcm?.(cut.frames * channels, bits, floating, { frames, rate, channels });
  return markExcerpt(readPcm(bytes, 'aiff', start + cut.start * channels * storageBits / 8, cut.frames, {
    channels, rate, bits, storageBits, floating, littleEndian, unsigned8: false,
  }), cut.start, frames);
}
