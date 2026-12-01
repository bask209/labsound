import { LabSoundError } from '../../contracts';
import { AacMp4 } from './mp4';
import { OggOpus } from './ogg';
import type { CodecCapability, EncodeFormat, EncodeSession, EncodeSpec } from './types';

export type NativeCodec = 'opus' | 'aac';

function configFor(format: EncodeFormat, spec: EncodeSpec & { codec: NativeCodec }): AudioEncoderConfig {
  const { sampleRate, channels } = format;
  const { codec, mode = codec === 'aac' ? 'cbr' : 'vbr', bitrateKbps = 128 } = spec;
  const bitrate = bitrateKbps * 1000;
  if (channels > 2) throw new LabSoundError('E_UNSUPPORTED_LAYOUT', { channels });
  if (!Number.isSafeInteger(bitrate) || bitrate < 6000 || bitrate > 512000 ||
      (mode !== 'cbr' && mode !== 'vbr') || spec.vbrQuality !== undefined ||
      (codec === 'aac' && sampleRate >= 65536)) {
    throw new LabSoundError('E_UNSUPPORTED_CODEC', { codec, sampleRate });
  }
  return {
    codec: codec === 'aac' ? 'mp4a.40.2' : 'opus', sampleRate,
    numberOfChannels: channels, bitrate, bitrateMode: mode === 'cbr' ? 'constant' : 'variable',
    ...(codec === 'opus' ? { opus: { frameDuration: 20000, format: 'opus' } } : { aac: { format: 'aac' } }),
  };
}

export async function nativeCapability(codec: NativeCodec): Promise<CodecCapability> {
  const unavailable = { codec, supported: false, backend: 'webcodecs' } as const;
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') {
    return { ...unavailable, reason: 'webcodecs-unavailable' };
  }
  try {
    const { supported } = await AudioEncoder.isConfigSupported(
      configFor({ channels: 2, sampleRate: 48000, frames: 1 }, { codec }),
    );
    return supported ? { ...unavailable, supported: true } : { ...unavailable, reason: 'config-unsupported' };
  } catch {
    return { ...unavailable, reason: 'probe-failed' };
  }
}

function copyDescription(buffer: AllowSharedBufferSource): Uint8Array {
  return ArrayBuffer.isView(buffer)
    ? new Uint8Array(buffer.buffer, buffer.byteOffset, buffer.byteLength).slice()
    : new Uint8Array(buffer).slice();
}

export async function webCodecsSession(
  format: EncodeFormat, spec: EncodeSpec & { codec: NativeCodec },
): Promise<EncodeSession> {
  const { codec } = spec;
  const unsupported = () => new LabSoundError('E_UNSUPPORTED_CODEC', { codec, sampleRate: format.sampleRate });
  if (typeof AudioEncoder === 'undefined' || typeof AudioData === 'undefined') throw unsupported();
  const requested = configFor(format, spec);
  const { supported, config } = await AudioEncoder.isConfigSupported(requested).catch(() => { throw unsupported(); });
  if (!supported || !config) throw unsupported();

  const opus = codec === 'opus';
  const muxer = opus ? new OggOpus(format) : new AacMp4(format, requested.bitrate!);
  let offset = 0;
  let description: Uint8Array | undefined;
  let failure: LabSoundError | undefined;
  let wake: (() => void) | undefined;
  const fail = (error: unknown) => {
    failure ??= error instanceof LabSoundError ? error : unsupported();
    wake?.();
  };
  const encoder = new AudioEncoder({
    output(chunk, metadata) {
      if (failure) return;
      try {
        const buffer = metadata?.decoderConfig?.description;
        if (buffer) {
          const config = copyDescription(buffer);
          if (!description) {
            description = config;
            muxer.start(config);
          } else if (config.length !== description.length || config.some((byte, i) => byte !== description![i])) {
            throw unsupported();
          }
        }
        if (!description) throw unsupported();
        const packet = new Uint8Array(chunk.byteLength);
        chunk.copyTo(packet);
        if (muxer instanceof OggOpus) muxer.append(packet);
        else muxer.append(packet, chunk.timestamp);
      } catch (error) {
        fail(error);
      }
    },
    error: fail,
  });
  encoder.ondequeue = () => wake?.();
  encoder.configure(config);
  const settings = {
    sampleRate: format.sampleRate, channels: format.channels,
    bitrateKbps: requested.bitrate! / 1000, mode: requested.bitrateMode === 'constant' ? 'cbr' : 'vbr',
    ...(opus && { frameDurationMs: 20, granuleRate: 48000 }),
  };
  return {
    async push(input) {
      while (!failure && encoder.encodeQueueSize >= 4) {
        await new Promise<void>((resolve) => { wake = resolve; });
        wake = undefined;
      }
      if (failure) throw failure;
      const numberOfFrames = input[0].length;
      const pcm = new Float32Array(numberOfFrames * format.channels);
      input.forEach((channel, index) => pcm.set(channel, index * numberOfFrames));
      const audio = new AudioData({
        format: 'f32-planar', sampleRate: format.sampleRate, numberOfFrames, numberOfChannels: format.channels,
        timestamp: Math.round(offset / format.sampleRate * 1e6), data: pcm,
      });
      try {
        encoder.encode(audio);
        offset += numberOfFrames;
      } finally {
        audio.close();
      }
    },
    async finish() {
      try {
        if (failure) throw failure;
        await encoder.flush();
        if (failure) throw failure;
        return {
          ...muxer.finish(), mime: opus ? 'audio/ogg' : 'audio/mp4', container: opus ? 'ogg' : 'mp4',
          encoder: { name: opus ? 'WebCodecs Opus' : 'WebCodecs AAC-LC', version: 'browser/OS (unreported)', settings },
        };
      } catch (error) {
        throw failure ?? (error instanceof LabSoundError ? error : unsupported());
      } finally {
        if (encoder.state !== 'closed') encoder.close();
      }
    },
  };
}
