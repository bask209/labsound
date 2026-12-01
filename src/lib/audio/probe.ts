import { LabSoundError, type Container } from '../../contracts';
import { boundedEnd, guardBytes, tag, viewOf } from './pcm';
import { id3End, isMp3Header, sniffContainer } from './sniff';
import { probeMp4 } from './probe-mp4';

export interface LossyProbe {
  codec: 'mp3' | 'aac' | 'opus' | 'vorbis';
  sampleRate: number;
  channels: number;
  /** Frame count before container trims, or the granule duration for Vorbis. */
  rawFrames: number;
  /** Timestamp duration can include leading priming and omit tail padding. */
  timestampFrames?: number;
  /** Packet-derived ceiling on decoder allocation when timestamps are untrusted. */
  maxDecodedFrames?: number;
  encoderDelay: number | null;
  encoderPadding: number | null;
  /** Reason the decoder's PCM must be preserved despite available timing metadata. */
  trimNoteKey?: 'audio.note.conflictingAacTiming';
  /** MPEG synthesis adds latency before the first encoded PCM sample. */
  decoderDelay?: number;
  /** End of the verified MPEG byte prefix, excluding trailing metadata. */
  verifiedEnd?: number;
}

const MP3_RATES = [44100, 48000, 32000];
const MP3_V1_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MP3_V2_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

function invalid(): never {
  throw new LabSoundError('E_CORRUPT_HEADER');
}

function probeMp3(bytes: Uint8Array): LossyProbe {
  const start = tag(bytes, 0, 'ID3') ? id3End(bytes) : 0;
  if (start === null) throw new LabSoundError(bytes.length < 10 ? 'E_TRUNCATED' : 'E_CORRUPT_HEADER');
  boundedEnd(start, 4, bytes.length);
  if (!isMp3Header(bytes, start)) throw new LabSoundError('E_UNSUPPORTED_CODEC');
  const view = viewOf(bytes);
  const version = (bytes[start + 1] >> 3) & 3;
  const mpeg1 = version === 3;
  const samples = mpeg1 ? 1152 : 576;
  const bitrateTable = mpeg1 ? MP3_V1_BITRATES : MP3_V2_BITRATES;
  const rateBits = (bytes[start + 2] >> 2) & 3;
  const sampleRate = MP3_RATES[rateBits] / (mpeg1 ? 1 : version === 2 ? 2 : 4);
  const channels = (bytes[start + 3] >> 6) === 3 ? 1 : 2;
  const sideInfo = mpeg1 ? (channels === 1 ? 17 : 32) : (channels === 1 ? 9 : 17);
  let declaredFrames = 0;
  let delay: number | null = null;
  let padding: number | null = null;
  let count = 0;
  let hasXing = false;
  let pos = start;
  while (pos < bytes.length) {
    if ((bytes.length - pos === 128 && tag(bytes, pos, 'TAG')) || tag(bytes, pos, 'APETAGEX')) break;
    if (bytes.length - pos < 4) throw new LabSoundError('E_TRUNCATED');
    if (!isMp3Header(bytes, pos) || ((bytes[pos + 1] >> 3) & 3) !== version ||
        ((bytes[pos + 2] >> 2) & 3) !== rateBits || ((bytes[pos + 3] >> 6) === 3) !== (channels === 1)) {
      invalid();
    }
    const bitrate = bitrateTable[bytes[pos + 2] >> 4];
    if (!bitrate) throw new LabSoundError('E_UNSUPPORTED_CODEC'); // Free-format MPEG audio.
    const length = Math.floor(samples / 8 * bitrate * 1000 / sampleRate) + ((bytes[pos + 2] >> 1) & 1);
    const end = boundedEnd(pos, length, bytes.length);
    if (count === 0) {
      let xing = pos + 4 + ((bytes[pos + 1] & 1) ? 0 : 2) + sideInfo;
      if (xing + 8 <= end && (tag(bytes, xing, 'Xing') || tag(bytes, xing, 'Info'))) {
        hasXing = true;
        const flags = view.getUint32(xing + 4);
        xing += 8;
        if (flags & 1) {
          boundedEnd(xing, 4, end);
          declaredFrames = view.getUint32(xing);
          xing += 4;
        }
        xing = boundedEnd(xing, ((flags & 2) ? 4 : 0) + ((flags & 4) ? 100 : 0) + ((flags & 8) ? 4 : 0), end);
        if (xing + 24 <= end && ['LAME', 'Lavc', 'Lavf'].some((name) => tag(bytes, xing, name))) {
          delay = bytes[xing + 21] * 16 + (bytes[xing + 22] >> 4);
          padding = (bytes[xing + 22] & 15) * 256 + bytes[xing + 23];
          if (delay === 0 && padding === 0) delay = padding = null;
        }
      }
    }
    count++;
    pos = end;
  }
  const frameCount = count - Number(hasXing);
  if (!frameCount || (declaredFrames && declaredFrames !== frameCount)) invalid();
  const rawFrames = frameCount * samples;
  if ((delay ?? 0) + (padding ?? 0) >= rawFrames) invalid();
  return {
    codec: 'mp3', sampleRate, channels, rawFrames, encoderDelay: delay,
    encoderPadding: padding, decoderDelay: 529, verifiedEnd: pos,
  };
}

function opusPacketDuration(toc: number, second: number, length: number): number {
  const config = toc >> 3;
  const unit = config < 12 ? [480, 960, 1920, 2880][config % 4]
    : config < 16 ? [480, 960][config % 2] : [120, 240, 480, 960][config % 4];
  const code = toc & 3;
  const count = code === 0 ? 1 : code === 3 ? (length >= 2 ? second & 63 : 0) : 2;
  if (!count || count * unit > 5760) invalid();
  return count * unit;
}

const oggCrcTable = Uint32Array.from({ length: 256 }, (_, value) => {
  let crc = value << 24;
  for (let bit = 0; bit < 8; bit++) crc = (crc << 1) ^ (crc < 0 ? 0x04c11db7 : 0);
  return crc;
});

function oggPageCrc(bytes: Uint8Array, start: number, end: number): number {
  let crc = 0;
  for (let i = start; i < end; i++) {
    // The on-disk checksum field is treated as zero.
    const byte = i >= start + 22 && i < start + 26 ? 0 : bytes[i];
    crc = (crc << 8) ^ oggCrcTable[(crc >>> 24) ^ byte];
  }
  return crc >>> 0;
}

function probeOgg(bytes: Uint8Array): LossyProbe {
  const view = viewOf(bytes);
  let serial: number | undefined;
  let sequence = 0;
  let packet = 0;
  let packetLength = 0;
  const prefix = new Uint8Array(276); // Largest Opus identification header.
  let codec: 'opus' | 'vorbis' | undefined;
  let channels = 0;
  let sampleRate = 0;
  let preSkip = 0;
  let vorbisMaxBlock = 0;
  let decodedFrames = 0;
  let granule = 0;
  let firstGranuleOffset: number | undefined;
  let lastPacketFrames = 0;
  let eos = false;
  for (let pos = 0; pos < bytes.length;) {
    const table = boundedEnd(pos, 27, bytes.length);
    if (!tag(bytes, pos, 'OggS') || bytes[pos + 4] !== 0) invalid();
    const body = boundedEnd(table, bytes[pos + 26], bytes.length);
    let bodySize = 0;
    for (let i = table; i < body; i++) bodySize += bytes[i];
    const pageEnd = boundedEnd(body, bodySize, bytes.length);
    if (oggPageCrc(bytes, pos, pageEnd) !== view.getUint32(pos + 22, true)) invalid();
    const flags = bytes[pos + 5];
    const pageSerial = view.getUint32(pos + 14, true);
    if (serial === undefined) serial = pageSerial;
    if (serial !== pageSerial) throw new LabSoundError('E_UNSUPPORTED_CODEC'); // Chained or multiplexed streams.
    if (flags & ~7 || Boolean(flags & 2) !== (sequence === 0) ||
        Boolean(flags & 1) !== (packetLength > 0) || eos ||
        view.getUint32(pos + 18, true) !== sequence++) invalid();
    eos = Boolean(flags & 4);
    const position = view.getBigUint64(pos + 6, true);
    let start = body;
    const firstPacket = packet;
    for (let i = table; i < body; i++) {
      const size = bytes[i];
      const end = start + size;
      if (packetLength < prefix.length) {
        prefix.set(bytes.subarray(start, Math.min(end, start + prefix.length - packetLength)), packetLength);
      }
      start = end;
      packetLength += size;
      if (size === 255) continue;

      if (packet === 0) {
        if (packetLength >= 19 && tag(prefix, 0, 'OpusHead')) {
          if (prefix[8] >= 16) throw new LabSoundError('E_UNSUPPORTED_CODEC');
          codec = 'opus';
          channels = prefix[9];
          preSkip = prefix[10] + 256 * prefix[11];
          sampleRate = 48000; // OpusHead's input rate is informational.
          if (prefix[18]) {
            if (packetLength < 21 + channels || !prefix[19] || prefix[20] > prefix[19] ||
                prefix[19] + prefix[20] > 255) invalid();
            for (let c = 0; c < channels; c++) {
              if (prefix[21 + c] !== 255 && prefix[21 + c] >= prefix[19] + prefix[20]) invalid();
            }
          } else if (channels > 2) invalid();
        } else if (packetLength >= 30 && prefix[0] === 1 && tag(prefix, 1, 'vorbis')) {
          const header = viewOf(prefix);
          if (header.getUint32(7, true) !== 0 || !(prefix[29] & 1)) invalid();
          codec = 'vorbis';
          channels = prefix[11];
          sampleRate = header.getUint32(12, true);
          const small = prefix[28] & 15;
          const large = prefix[28] >> 4;
          if (small < 6 || large < small || large > 13) invalid();
          vorbisMaxBlock = 2 ** large;
        } else {
          throw new LabSoundError('E_UNSUPPORTED_CODEC');
        }
        if (!channels || !sampleRate || sampleRate > 0x7fffffff) invalid();
        if (channels > 32) throw new LabSoundError('E_UNSUPPORTED_LAYOUT');
      } else if (codec === 'opus') {
        if (packet === 1) {
          if (packetLength < 16 || !tag(prefix, 0, 'OpusTags')) invalid();
        } else {
          if (!packetLength) invalid();
          lastPacketFrames = opusPacketDuration(prefix[0], prefix[1], packetLength);
          decodedFrames += lastPacketFrames;
          guardBytes(decodedFrames * channels * 4);
        }
      } else if (packet <= 2 && (packetLength < 7 || prefix[0] !== 2 * packet + 1 || !tag(prefix, 1, 'vorbis'))) {
        invalid();
      }
      packet++;
      packetLength = 0;
    }
    const hasPosition = position !== 0xffffffffffffffffn;
    const completedPacket = packet !== firstPacket;
    const completedAudio = codec === 'opus' && completedPacket && packet > 2;
    if (codec === 'opus' && (hasPosition !== completedPacket || (eos && !completedAudio))) invalid();
    if (hasPosition) {
      const frame = Number(position);
      guardBytes(frame * Math.max(1, channels) * 4);
      if (frame < granule) invalid();
      if (completedAudio) {
        firstGranuleOffset ??= Math.max(0, frame - decodedFrames);
        const calculated = firstGranuleOffset + decodedFrames;
        if (frame > calculated || (eos ? calculated - frame > lastPacketFrames : frame !== calculated)) invalid();
      }
      granule = frame;
    } else if (eos) invalid();
    pos = pageEnd;
  }
  if (!eos || packetLength || !codec || packet < (codec === 'opus' ? 3 : 4)) {
    throw new LabSoundError('E_TRUNCATED');
  }
  if (codec === 'vorbis') {
    const maxDecodedFrames = (packet - 2) * vorbisMaxBlock / 2;
    if (granule > maxDecodedFrames) invalid();
    return { codec, channels, sampleRate, rawFrames: granule, maxDecodedFrames, encoderDelay: null, encoderPadding: null };
  }
  const padding = decodedFrames + (firstGranuleOffset ?? 0) - granule;
  if (padding < 0 || preSkip + padding >= decodedFrames) invalid();
  return { codec, channels, sampleRate, rawFrames: decodedFrames, encoderDelay: preSkip, encoderPadding: padding };
}

export function probeLossy(bytes: Uint8Array, container: Container = sniffContainer(bytes)): LossyProbe {
  guardBytes(bytes.byteLength);
  if (container === 'mp3') return probeMp3(bytes);
  if (container === 'ogg') return probeOgg(bytes);
  if (container === 'mp4') return probeMp4(bytes);
  throw new LabSoundError('E_UNSUPPORTED_CODEC');
}
