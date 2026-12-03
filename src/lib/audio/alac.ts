import { LabSoundError } from '../../contracts';
import { allocateChannels, guardBytes, nativeAudio } from './pcm';
import type { AlacProbe } from './probe-mp4';

// Apple Lossless bitstream, as documented by the Apple ALAC project and
// MultimediaWiki. The packet reader, entropy decoder and predictor are TS.
class PacketBits {
  private position: number;

  constructor(private bytes: Uint8Array, offset: number, private end: number) {
    this.position = offset * 8;
  }

  read(count: number): number {
    if (this.position + count > this.end * 8) throw new LabSoundError('E_TRUNCATED');
    let value = 0;
    while (count > 0) {
      const available = 8 - (this.position & 7);
      const take = Math.min(available, count);
      value = value * (1 << take) + ((this.bytes[Math.floor(this.position / 8)] >> (available - take)) & ((1 << take) - 1));
      this.position += take;
      count -= take;
    }
    return value;
  }

  signed(count: number): number {
    return extend(this.read(count), count);
  }

  rice(k: number, escapeBits: number): number {
    let prefix = 0;
    while (prefix < 9 && this.read(1)) prefix++;
    if (prefix === 9) return this.read(escapeBits);
    if (k === 1) return prefix;
    const extra = this.read(k);
    if (extra < 2) this.position--;
    return prefix * ((1 << k) - 1) + Math.max(0, extra - 1);
  }
}

function extend(value: number, bits: number): number {
  const shift = 32 - bits;
  return (value << shift) >> shift;
}

function corrupt(): never {
  throw new LabSoundError('E_DECODE_FAILED', { codec: 'ALAC' });
}

function unsupported(): never {
  throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec: 'ALAC' });
}

function residuals(reader: PacketBits, output: Int32Array, bits: number, probe: AlacProbe, modifier: number): void {
  const multiplier = Math.floor(probe.historyMult * modifier / 4);
  let history = probe.initialHistory;
  let nextSign = 0;
  for (let i = 0; i < output.length; i++) {
    const k = Math.min(31 - Math.clz32((history >> 9) + 3), probe.riceLimit);
    const code = reader.rice(k, bits) + nextSign;
    if (code >= 2 ** bits) corrupt();
    output[i] = code % 2 ? -Math.floor(code / 2) - 1 : code / 2;
    nextSign = 0;
    history = code > 65535 ? 65535 : history + code * multiplier - ((history * multiplier) >> 9);
    if (history < 128 && i + 1 < output.length) {
      const runK = Math.min(7 - (31 - Math.clz32(history)) + ((history + 16) >> 6), probe.riceLimit);
      const run = reader.rice(runK, 16);
      if (run >= output.length - i) corrupt();
      output.fill(0, i + 1, i + 1 + run);
      i += run;
      nextSign = run < 65535 ? 1 : 0;
      history = 0;
    }
  }
}

function integrate(values: Int32Array, bits: number, end: number): void {
  for (let i = 1; i < end; i++) values[i] = extend(values[i - 1] + values[i], bits);
}

function predict(values: Int32Array, bits: number, quant: number, weights: Int16Array): void {
  const order = weights.length;
  if (!order) return;
  if (order === 31) {
    integrate(values, bits, values.length);
    return;
  }
  integrate(values, bits, Math.min(order + 1, values.length));
  const rounding = 1 << (quant - 1);
  for (let i = order + 1; i < values.length; i++) {
    const base = values[i - order - 1];
    let sum = rounding;
    for (let j = 0; j < order; j++) sum = (sum + Math.imul(values[i - j - 1] - base, weights[j])) | 0;
    let error = values[i];
    values[i] = extend(base + (sum >> quant) + error, bits);
    const sign = Math.sign(error);
    for (let j = order - 1; j >= 0 && Math.sign(error) === sign && sign !== 0; j--) {
      const difference = (base - values[i - j - 1]) | 0;
      const step = Math.sign(difference) * sign;
      weights[j] -= step;
      error -= ((Math.imul(difference, step)) >> quant) * (order - j);
    }
  }
}

function decodePacket(reader: PacketBits, probe: AlacProbe, channels: Int32Array[], start: number): number {
  const element = reader.read(3);
  if (element !== (probe.channels === 1 ? 0 : 1)) return unsupported();
  reader.read(4); // Element instance tag.
  if (reader.read(12)) corrupt();
  const partial = reader.read(1);
  const shiftedBits = reader.read(2) * 8;
  const uncompressed = reader.read(1);
  const frames = partial ? reader.read(32) : probe.packetFrames;
  if (!frames || frames > probe.packetFrames || frames > probe.rawFrames - start) corrupt();

  if (uncompressed) {
    for (let i = start; i < start + frames; i++) {
      for (const channel of channels) channel[i] = reader.signed(probe.bits);
    }
  } else {
    const residualBits = probe.bits - shiftedBits + probe.channels - 1;
    if (residualBits < 1 || residualBits > 32) return unsupported();
    const matrixShift = reader.read(8);
    const matrixWeight = reader.read(8);
    if (matrixWeight && matrixShift > 31) corrupt();
    const predictors = channels.map(() => {
      const mode = reader.read(4);
      const quant = reader.read(4);
      const modifier = reader.read(3);
      const order = reader.read(5);
      if ((mode !== 0 && mode !== 15) || (!quant && order !== 0 && order !== 31)) return unsupported();
      const weights = Int16Array.from({ length: order }, () => reader.signed(16));
      return { mode, quant, modifier, weights };
    });
    const low = shiftedBits ? allocateChannels(probe.channels, frames, Int32Array) : [];
    if (shiftedBits) {
      for (let i = 0; i < frames; i++) {
        for (const channel of low) channel[i] = reader.read(shiftedBits);
      }
    }
    const decoded = channels.map((channel, c) => {
      const values = channel.subarray(start, start + frames);
      const { mode, quant, modifier, weights } = predictors[c];
      residuals(reader, values, residualBits, probe, modifier);
      if (mode === 15) integrate(values, residualBits, frames);
      predict(values, residualBits, quant, weights);
      return values;
    });
    if (decoded.length === 2 && matrixWeight) {
      const [left, right] = decoded;
      for (let i = 0; i < frames; i++) {
        const difference = right[i];
        right[i] = left[i] - (Math.imul(difference, matrixWeight) >> matrixShift);
        left[i] = right[i] + difference;
      }
    }
    for (let c = 0; c < decoded.length; c++) {
      const values = decoded[c];
      for (let i = 0; i < frames; i++) {
        values[i] = extend(shiftedBits ? (values[i] << shiftedBits) | low[c][i] : values[i], probe.bits);
      }
    }
  }
  if (reader.read(3) !== 7) return unsupported();
  return frames;
}

export function decodeAlac(bytes: Uint8Array, probe: AlacProbe, checkPcm: (samples: number, bits: number) => void, checkpoint: () => void) {
  const { channels, rawFrames, sampleRate, bits } = probe;
  const samples = channels * rawFrames;
  const scratchSamples = channels * Math.min(probe.packetFrames, rawFrames);
  guardBytes(bytes.length * 2 + samples * (8 + Math.ceil(bits / 8) * 2) + scratchSamples * 4);
  checkPcm(samples + scratchSamples, bits);
  const int = allocateChannels(channels, rawFrames, Int32Array);
  let frame = 0;
  for (const { offset, length } of probe.packets) {
    checkpoint();
    frame += decodePacket(new PacketBits(bytes, offset, offset + length), probe, int, frame);
  }
  if (frame !== rawFrames) corrupt();
  const float = int.map((channel) => Float32Array.from(channel, (code) => code / 2 ** (bits - 1)));
  const audio = nativeAudio(bytes, 'mp4', sampleRate, bits, float, int);
  audio.descriptor.codec = 'alac';
  return audio;
}
