import { LabSoundError } from '../../contracts';
import { allocateChannels, boundedEnd, guardBytes, nativeAudio, tag, viewOf } from './pcm';

// WavPack v4 integer PCM bitstream. Format reference: WavPack File Format
// (wavpack.com/WavPack.pdf). This implementation does not share codec code.
const SAMPLE_RATES = [6000, 8000, 9600, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000, 64000, 88200, 96000, 192000];
const UNSUPPORTED_FLAGS = 0xa0000488; // DSD, reserved, hybrid balance, floating point, hybrid.
const INITIAL_FINAL = 0x1800;
const FALSE_STEREO = 0x40000000;
const EXTENDED_INT = 0x100;

function corrupt(): never {
  throw new LabSoundError('E_DECODE_FAILED', { codec: 'WavPack' });
}

function unsupported(): never {
  throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec: 'WavPack' });
}

class PackedBits {
  private position = 0;

  constructor(private bytes: Uint8Array) {}

  read(count: number): number {
    if (this.position + count > this.bytes.length * 8) throw new LabSoundError('E_TRUNCATED');
    let result = 0;
    let place = 1;
    while (count > 0) {
      const bit = this.position & 7;
      const take = Math.min(8 - bit, count);
      result += place * ((this.bytes[Math.floor(this.position / 8)] >> bit) & ((1 << take) - 1));
      place *= 1 << take;
      this.position += take;
      count -= take;
    }
    return result;
  }

  unary(limit: number): number {
    let value = 0;
    while (value < limit && this.read(1)) value++;
    return value;
  }

  extendedUnary(): number {
    const length = this.unary(33);
    if (length > 32) corrupt();
    return length < 2 ? length : 2 ** (length - 1) + this.read(length - 1);
  }

  bounded(max: number): number {
    if (max === 0) return 0;
    const bits = 32 - Math.clz32(max);
    const shortCodes = 2 ** bits - max - 1;
    const code = this.read(bits - 1);
    return code < shortCodes ? code : code * 2 - shortCodes + this.read(1);
  }
}

// The stored base-2 logarithm has an eight-bit fractional part.
const EXP = Uint16Array.from({ length: 256 }, (_, i) => Math.round(256 * 2 ** (i / 256)));

function exp(log: number): number {
  const magnitude = Math.abs(log);
  const value = Math.floor(EXP[magnitude & 255] * 2 ** ((magnitude >> 8) - 9));
  if (value > 0x80000000) corrupt();
  return log < 0 ? -value : value;
}

class Entropy {
  private pendingZero = false;
  private pendingOne = false;
  private zeroes = 0;
  private median: number[][];

  constructor(private bits: PackedBits, vars: Uint8Array, channels: number) {
    if (vars.length !== channels * 6) corrupt();
    const view = viewOf(vars);
    this.median = Array.from({ length: channels }, (_, c) =>
      Array.from({ length: 3 }, (_, i) => exp(view.getUint16(c * 6 + i * 2, true))));
  }

  read(channel: number): number {
    if (this.zeroes > 0) {
      if (--this.zeroes) return 0;
    } else if (!this.pendingZero && !this.pendingOne && this.median[0][0] < 2 && (this.median[1]?.[0] ?? 0) < 2) {
      this.zeroes = this.bits.extendedUnary();
      if (this.zeroes) {
        for (const state of this.median) state.fill(0);
        return 0;
      }
    }

    let band = 0;
    if (this.pendingZero) {
      this.pendingZero = false;
    } else {
      let prefix = this.bits.unary(17);
      if (prefix === 17) corrupt();
      if (prefix === 16) prefix += this.bits.extendedUnary();
      band = Math.floor(prefix / 2) + Number(this.pendingOne);
      this.pendingOne = prefix % 2 === 1;
      this.pendingZero = !this.pendingOne;
    }

    const state = this.median[channel];
    let low = 0;
    let width = 0;
    for (let i = 0; i < 3; i++) {
      const divisor = 128 >> i;
      width = Math.floor(state[i] / 16) + 1;
      if (band === i) {
        state[i] -= Math.floor((state[i] + divisor - 2) / divisor) * 2;
        break;
      }
      state[i] += Math.floor((state[i] + divisor) / divisor) * 5;
      low += width;
      if (i === 2) low += (band - 3) * width;
    }
    if (low + width > 0x80000000) corrupt();
    const code = low + this.bits.bounded(width - 1);
    return this.bits.read(1) ? ~code : code;
  }

  finish(): void {
    if (this.zeroes > 1) corrupt();
  }
}

interface Pass {
  term: number;
  delta: number;
  weights: number[];
  history: Int32Array[];
}

function decorrelation(terms: Uint8Array, weights: Uint8Array, samples: Uint8Array, channels: number): Pass[] {
  if (terms.length > 16 || weights.length > terms.length * channels || weights.length % channels || samples.length % 2) corrupt();
  let weightAt = 0;
  let sampleAt = 0;
  const view = viewOf(samples);
  const previous = () => sampleAt < samples.length ? exp(view.getInt16((sampleAt += 2) - 2, true)) : 0;
  const passes = Array.from(terms).map((item) => {
    const term = (item & 31) - 5;
    const delta = item >> 5;
    if (!((term >= 1 && term <= 8) || term === 17 || term === 18 || (term >= -3 && term <= -1 && channels === 2))) corrupt();
    const history = allocateChannels(channels, 8, Int32Array);
    const passWeights = history.map(() => {
      const weight = ((weights[weightAt++] ?? 0) << 24) >> 21;
      return weight > 0 ? weight + ((weight + 64) >> 7) : weight;
    });
    if (term > 8) {
      for (const channel of history) {
        channel[0] = previous();
        channel[1] = previous();
      }
    } else {
      for (let i = 0; i < Math.max(1, term); i++) {
        for (const channel of history) channel[i] = previous();
      }
    }
    return { term, delta, weights: passWeights, history };
  }).reverse();
  if (sampleAt !== samples.length) corrupt();
  return passes;
}

function applyPass(pass: Pass, c: number, previous: number, residual: number): number {
  const weight = pass.weights[c];
  if (previous && residual) {
    const next = weight + ((previous ^ residual) < 0 ? -pass.delta : pass.delta);
    pass.weights[c] = pass.term < 0 ? Math.max(-1024, Math.min(1024, next)) : next;
  }
  return (Math.floor((weight * previous + 512) / 1024) + residual) | 0;
}

function restore(pass: Pass, frame: number, codes: Int32Array): void {
  const { term, history } = pass;
  if (term > 0) {
    for (let c = 0; c < codes.length; c++) {
      const ring = history[c];
      if (term <= 8) {
        codes[c] = applyPass(pass, c, ring[frame & 7], codes[c]);
        ring[(frame + term) & 7] = codes[c];
      } else {
        const a = ring[0], b = ring[1];
        const previous = term === 17 ? (a * 2 - b) | 0 : ((a * 3 - b) | 0) >> 1;
        codes[c] = applyPass(pass, c, previous, codes[c]);
        ring[1] = a;
        ring[0] = codes[c];
      }
    }
  } else {
    // Cross-channel terms predict from the other channel, using either its
    // current sample or its stored previous sample.
    const left = history[0], right = history[1];
    if (term === -2) {
      codes[1] = applyPass(pass, 1, right[0], codes[1]);
      codes[0] = applyPass(pass, 0, codes[1], codes[0]);
      right[0] = codes[0];
    } else {
      codes[0] = applyPass(pass, 0, left[0], codes[0]);
      codes[1] = applyPass(pass, 1, term === -1 ? codes[0] : right[0], codes[1]);
      left[0] = codes[1];
      right[0] = codes[0];
    }
  }
}

function metadata(bytes: Uint8Array, start: number, end: number): Map<number, Uint8Array> {
  const result = new Map<number, Uint8Array>();
  for (let p = start; p < end;) {
    boundedEnd(p, 2, end);
    const id = bytes[p++];
    let words = bytes[p++];
    if (id & 128) {
      boundedEnd(p, 2, end);
      words += bytes[p++] * 256;
      words += bytes[p++] * 65536;
    }
    const stop = boundedEnd(p, words * 2, end);
    const size = words * 2 - Number(!!(id & 64));
    if (size < 0) corrupt();
    const type = id & 63;
    if ([2, 3, 4, 5, 9, 10, 12, 0x27].includes(type)) {
      if (result.has(type)) corrupt();
      result.set(type, bytes.subarray(p, p + size));
    } else if (!(type & 32) && type !== 0 && type !== 1 && type !== 13) {
      unsupported();
    }
    p = stop;
  }
  return result;
}

function decodeBlock(data: Map<number, Uint8Array>, flags: number, int: Int32Array[], start: number, count: number, crc: number): void {
  const need = (id: number) => data.get(id) ?? corrupt();
  const falseStereo = !!(flags & FALSE_STEREO);
  const channels = flags & 4 || falseStereo ? 1 : 2;
  const passes = decorrelation(need(2), data.get(3) ?? new Uint8Array(), data.get(4) ?? new Uint8Array(), channels);
  const entropy = new Entropy(new PackedBits(need(10)), need(5), channels);
  const shift = (flags >>> 13) & 31;
  const depthShift = 32 - (((flags & 3) + 1) * 8 - shift);
  const extra = flags & EXTENDED_INT ? need(9) : new Uint8Array(4);
  if (extra.length !== 4 || extra[0] + extra[1] + extra[2] + extra[3] + shift > 31 ||
      Array.from(extra).filter(Boolean).length > 1) corrupt();
  const [sent, zeros, ones, repeated] = extra;
  const extension = sent ? need(12) : undefined;
  if (extension) boundedEnd(0, 4, extension.length);
  const low = extension && new PackedBits(extension.subarray(4));
  const codes = new Int32Array(channels);
  let blockCrc = -1;
  let extendedCrc = -1;
  for (let f = 0; f < count; f++) {
    for (let c = 0; c < channels; c++) codes[c] = entropy.read(c);
    for (const pass of passes) restore(pass, f, codes);
    if (channels === 2 && flags & 16) {
      codes[1] -= codes[0] >> 1;
      codes[0] += codes[1];
    }
    for (let c = 0; c < channels; c++) {
      const code = codes[c];
      blockCrc = (blockCrc * 3 + code) | 0;
      let value = code;
      if (low) value = (code << sent) | low.read(sent);
      else if (zeros) value = code << zeros;
      else if (ones) value = ((code + 1) << ones) - 1;
      else if (repeated) value = ((code + (code & 1)) << repeated) - (code & 1);
      if (low) extendedCrc = (extendedCrc * 9 + (value & 65535) * 3 + (value >>> 16)) | 0;
      // The header shift describes padding below the declared PCM depth.
      if (((value << depthShift) >> depthShift) !== value) corrupt();
      int[c][start + f] = value;
    }
    if (falseStereo) int[1][start + f] = int[0][start + f];
  }
  entropy.finish();
  if ((blockCrc >>> 0) !== crc || (extension && (extendedCrc >>> 0) !== viewOf(extension).getUint32(0, true))) corrupt();
}

export function decodeWavPack(bytes: Uint8Array, checkPcm: (samples: number, bits: number) => void, checkpoint: () => void) {
  const view = viewOf(bytes);
  const blocks = function* () {
    let p = 0;
    while (tag(bytes, p, 'wvpk')) {
      const start = boundedEnd(p, 32, bytes.length);
      const size = view.getUint32(p + 4, true);
      if (size < 24 || size % 2) corrupt();
      const end = boundedEnd(p, size + 8, bytes.length);
      const version = view.getUint16(p + 8, true);
      const flags = view.getUint32(p + 24, true);
      const count = view.getUint32(p + 20, true);
      // All headers after the first can omit the stream's total count.
      const total = view.getUint32(p + 12, true);
      const index = view.getUint32(p + 16, true);
      const crc = view.getUint32(p + 28, true);
      if (version < 0x402 || version > 0x410 || view.getUint16(p + 10) || flags & UNSUPPORTED_FLAGS ||
          (count && (flags & INITIAL_FINAL) !== INITIAL_FINAL)) unsupported();
      yield { start, end, flags, count, total, index, crc };
      p = end;
    }
    // WavPack streams can be followed by APEv2 or ID3v1 metadata.
    if (p < bytes.length && !tag(bytes, p, 'APETAGEX') && !tag(bytes, p, 'TAG') &&
        !tag(bytes, bytes.length - 32, 'APETAGEX')) throw new LabSoundError('E_TRUNCATED');
  };

  let frames = 0;
  let channels = 0;
  let bits = 0;
  let rate = 0;
  let total = 0xffffffff;
  for (const block of blocks()) {
    checkpoint();
    if (!block.count) continue;
    const { flags } = block;
    const blockDepth = ((flags & 3) + 1) * 8 - ((flags >>> 13) & 31);
    const blockChannels = flags & 4 ? 1 : 2;
    const rateIndex = (flags >>> 23) & 15;
    const specialRate = rateIndex === 15 && metadata(bytes, block.start, block.end).get(0x27);
    if (specialRate && specialRate.length !== 3) corrupt();
    const blockRate = specialRate ? specialRate[0] + specialRate[1] * 256 + specialRate[2] * 65536 : SAMPLE_RATES[rateIndex];
    if (!blockRate || blockDepth < 1 || ((flags & 4) && (flags & FALSE_STEREO))) unsupported();
    if (block.index !== frames || (frames && (blockDepth !== bits || blockRate !== rate || blockChannels !== channels))) corrupt();
    if (!frames) total = block.total;
    bits = blockDepth;
    rate = blockRate;
    channels = blockChannels;
    frames += block.count;
    guardBytes(bytes.length * 2 + frames * channels * (8 + Math.ceil(bits / 8) * 2));
  }
  if (!frames || (total !== 0xffffffff && total !== frames)) throw new LabSoundError('E_TRUNCATED');
  checkPcm(frames * channels, bits);
  const int = allocateChannels(channels, frames, Int32Array);
  for (const { start, end, flags, count, index, crc } of blocks()) {
    checkpoint();
    if (count) decodeBlock(metadata(bytes, start, end), flags, int, index, count, crc);
  }
  const fullScale = 2 ** (bits - 1);
  const float = int.map((channel) => Float32Array.from(channel, (code) => code / fullScale));
  const audio = nativeAudio(bytes, 'wv', rate, bits, float, int);
  audio.descriptor.codec = 'wavpack';
  return audio;
}
