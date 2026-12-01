import type { WasmMediaEncoder } from 'wasm-media-encoders';
import { LabSoundError } from '../../contracts';
import { ByteCollector } from './bytes';
import { mp3Bitrates, tagMp3 } from './mp3';
import type { EncodeFormat, EncodeSession, EncodeSpec } from './types';

export type WasmCodec = 'mp3' | 'vorbis';

const MP3_SAMPLE_RATES = [8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000];

export function wasmSession(encoder: WasmMediaEncoder<'audio/mpeg' | 'audio/ogg'>, format: EncodeFormat, spec: EncodeSpec): EncodeSession {
  const { sampleRate, channels, frames } = format;
  const { codec } = spec;
  if (channels !== 1 && channels !== 2) throw new LabSoundError('E_UNSUPPORTED_LAYOUT', { channels });
  if (codec === 'mp3' && !MP3_SAMPLE_RATES.includes(sampleRate)) {
    throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec, sampleRate });
  }
  const mode = spec.mode ?? (codec === 'vorbis' || spec.vbrQuality !== undefined ? 'vbr' : 'cbr');
  const bitrate = mode === 'cbr' ? spec.bitrateKbps ?? 128 : undefined;
  const vbrQuality = mode === 'vbr' ? spec.vbrQuality ?? (codec === 'mp3' ? 4 : 3) : undefined;
  if ((mode !== 'cbr' && mode !== 'vbr') ||
      (codec === 'vorbis' && mode !== 'vbr') ||
      (spec.bitrateKbps !== undefined && mode !== 'cbr') ||
      (spec.vbrQuality !== undefined && mode !== 'vbr') ||
      (bitrate !== undefined && (bitrate <= 0 || !mp3Bitrates(sampleRate).includes(bitrate))) ||
      (vbrQuality !== undefined && (!Number.isFinite(vbrQuality) ||
        (codec === 'mp3' ? vbrQuality < 0 || vbrQuality >= 10 : vbrQuality < -1 || vbrQuality > 10)))) {
    throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec });
  }
  try {
    type Mp3Bitrate = Parameters<WasmMediaEncoder<'audio/mpeg'>['configure']>[0]['bitrate'];
    encoder.configure({ sampleRate, channels, bitrate: bitrate as Mp3Bitrate, vbrQuality });
  } catch {
    throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec, sampleRate, channels });
  }
  const output = new ByteCollector();
  const settings = {
    sampleRate, channels, mode,
    ...(bitrate === undefined ? {} : { bitrateKbps: bitrate }),
    ...(vbrQuality === undefined ? {} : { vbrQuality }),
  };
  return {
    push(input) {
      output.append(encoder.encode(input));
    },
    finish() {
      output.append(encoder.finalize());
      const bytes = output.finish();
      if (codec === 'mp3') {
        return {
          ...tagMp3(bytes, sampleRate, frames, bitrate), mime: 'audio/mpeg', container: 'mp3',
          encoder: { name: 'LAME', version: '3.100 (wasm-media-encoders 0.7.0)', settings },
        };
      }
      return {
        bytes, mime: 'audio/ogg', container: 'ogg',
        encoder: { name: 'libvorbis', version: '1.3.7 (wasm-media-encoders 0.7.0)', settings },
      };
    },
  };
}
