import { LabSoundError } from '../../contracts';
import { probeLossy } from '../audio/probe';
import { isMp3Header } from '../audio/sniff';
import { joinBytes } from './bytes';

const RATES = [44100, 48000, 32000];
const MPEG1_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MPEG2_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const LAME_DELAY = 576;

export function mp3Bitrates(sampleRate: number): readonly number[] {
  return sampleRate >= 32000 ? MPEG1_BITRATES : MPEG2_BITRATES;
}

function lameCrc(bytes: Uint8Array): number {
  let crc = 0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xa001 : 0);
  }
  return crc;
}

/** The WASM wrapper emits audio frames. Prepend the seekable LAME timing frame. */
export function tagMp3(
  audio: Uint8Array, sampleRate: number, frames: number, bitrateKbps?: number,
): { bytes: Uint8Array; expectedDelay: number; padding: number } {
  const invalid = () => new LabSoundError('E_UNSUPPORTED_CODEC', { codec: 'mp3', sampleRate });
  if (!isMp3Header(audio, 0)) throw invalid();
  const version = (audio[1] >> 3) & 3;
  const mpeg1 = version === 3;
  const frameSamples = mpeg1 ? 1152 : 576;
  const rate = RATES[(audio[2] >> 2) & 3] / (mpeg1 ? 1 : version === 2 ? 2 : 4);
  if (rate !== sampleRate) throw invalid();
  const table = mp3Bitrates(rate);
  const frameBytes = (bitrate: number) => Math.floor(frameSamples * bitrate * 125 / rate);
  let audioFrameCount = 0;
  for (let offset = 0; offset < audio.length;) {
    if (!isMp3Header(audio, offset)) throw invalid();
    const bitrate = table[audio[offset + 2] >> 4];
    if (!bitrate || (bitrateKbps !== undefined && bitrate !== bitrateKbps)) throw invalid();
    offset += frameBytes(bitrate) + ((audio[offset + 2] >> 1) & 1);
    if (offset > audio.length) throw invalid();
    audioFrameCount++;
  }

  const padding = audioFrameCount * frameSamples - LAME_DELAY - frames;
  if (padding < 529 || padding > 4095) throw invalid();
  const mono = (audio[3] >> 6) === 3;
  const xing = 4 + (mpeg1 ? (mono ? 17 : 32) : (mono ? 9 : 17));
  const tag = xing + 16;
  const metadataBitrate = table.find((rate) => rate >= (bitrateKbps ?? 0) && frameBytes(rate) >= tag + 36);
  if (!metadataBitrate) throw invalid();
  const header = new Uint8Array(frameBytes(metadataBitrate));
  const view = new DataView(header.buffer);
  header.set(audio.subarray(0, 4));
  header[1] |= 1; // No MPEG frame CRC. The LAME tag has its own CRC below.
  header[2] = (table.indexOf(metadataBitrate) << 4) | (audio[2] & 13);
  header.set(new TextEncoder().encode(bitrateKbps === undefined ? 'Xing' : 'Info'), xing);
  view.setUint32(xing + 4, 3); // Frame count and stream byte length.
  view.setUint32(xing + 8, audioFrameCount);
  view.setUint32(xing + 12, header.length + audio.length);
  header.set(new TextEncoder().encode('LAME3.100'), tag);
  header[tag + 9] = bitrateKbps === undefined ? 4 : 1;
  header[tag + 20] = Math.min(bitrateKbps ?? 0, 255);
  header[tag + 21] = LAME_DELAY >> 4;
  header[tag + 22] = ((LAME_DELAY & 15) << 4) | (padding >> 8);
  header[tag + 23] = padding & 255;
  view.setUint32(tag + 28, header.length + audio.length);
  view.setUint16(tag + 32, lameCrc(audio));
  view.setUint16(tag + 34, lameCrc(header.subarray(0, tag + 34)));
  const bytes = joinBytes([header, audio]);
  // Verify the same gapless fields that decodeFile will consume.
  const probe = probeLossy(bytes, 'mp3');
  if (probe.encoderDelay !== LAME_DELAY || probe.encoderPadding !== padding) throw invalid();
  return { bytes, expectedDelay: LAME_DELAY, padding };
}
