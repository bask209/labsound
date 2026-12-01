import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createMp3Encoder, createOggEncoder } from 'wasm-media-encoders';
import { describe, expect, it } from 'vitest';
import { wasmSession } from '../../src/lib/encode/wasm';

const run = promisify(execFile);
const sampleRate = 48000;
const frames = sampleRate + 137;
const channels = [0, 1].map((channel) => Float32Array.from({ length: frames }, (_, frame) => {
  const t = frame / sampleRate;
  const gain = Math.min(1, frame / 1800, (frames - frame) / 1800);
  return gain * (0.35 * Math.sin(2 * Math.PI * (412 + 141 * channel + 89 * t) * t)
    + 0.08 * Math.sin(2 * Math.PI * (1200 + 68 * channel) * t));
}));

describe('WASM encoders with FFmpeg', () => {
  it.each([
    { codec: 'mp3', create: createMp3Encoder, suffix: 'mp3', mode: 'cbr', bitrateKbps: 128 },
    { codec: 'mp3', create: createMp3Encoder, suffix: 'mp3', mode: 'vbr', vbrQuality: 3 },
    { codec: 'vorbis', create: createOggEncoder, suffix: 'ogg', mode: 'vbr', vbrQuality: 4 },
  ] as const)('$codec $mode preserves rate, channels and timing', async ({ create, suffix, ...spec }) => {
    const session = wasmSession(await create(), { sampleRate, channels: channels.length, frames }, spec);
    for (let i = 0; i < frames; i += 4096) session.push(channels.map((channel) => channel.subarray(i, i + 4096)));
    const result = session.finish();
    const dir = mkdtempSync(join(tmpdir(), 'labsound-wasm-'));
    try {
      const file = join(dir, 'test.' + suffix);
      writeFileSync(file, (await result).bytes);
      const metadata = JSON.parse((await run('ffprobe', [
        '-v', 'error', '-cpucount', '1', '-show_streams', '-show_format', '-of', 'json', file,
      ], { encoding: 'utf8' })).stdout);
      const [stream] = metadata.streams;
      expect(stream.codec_name).toBe(spec.codec);
      expect(Number(stream.sample_rate)).toBe(sampleRate);
      expect(stream.channels).toBe(2);
      const bitrate = Number(stream.bit_rate);
      if (spec.bitrateKbps !== undefined) expect(bitrate / 1000).toBeCloseTo(spec.bitrateKbps, 0);
      else expect(bitrate).toBeGreaterThan(48_000);
      expect(bitrate).toBeLessThan(320_001);

      const { stdout: decoded } = await run('ffmpeg', [
        '-v', 'error', '-nostdin', '-cpucount', '1', '-threads', '1', '-i', file, '-f', 'f32le', 'pipe:1',
      ], { encoding: 'buffer' });
      expect(decoded.length).toBe(frames * 2 * 4);
      let power = 0;
      let error = 0;
      const lagErrors = Array.from({ length: 9 }, () => 0);
      for (let f = 2048; f < frames - 2048; f++) {
        for (let c = 0; c < 2; c++) {
          const x = channels[c][f];
          const y = decoded.readFloatLE((f * 2 + c) * 4);
          power += x * x;
          error += (x - y) ** 2;
          for (let d = -4; d <= 4; d++) {
            lagErrors[d + 4] += (x - decoded.readFloatLE(((f + d) * 2 + c) * 4)) ** 2;
          }
        }
      }
      expect(10 * Math.log10(error / power)).toBeLessThan(-19);
      expect(lagErrors.indexOf(Math.min(...lagErrors)) - 4).toBe(0);

      if (spec.codec === 'mp3') {
        const { bytes, expectedDelay, padding } = await result;
        const offset = Buffer.from(bytes).indexOf('LAME3.100');
        expect(offset).toBeGreaterThan(0);
        expect(bytes[offset + 21] * 16 + (bytes[offset + 22] >>> 4)).toBe(expectedDelay);
        expect((bytes[offset + 22] & 15) * 256 + bytes[offset + 23]).toBe(padding);
        const packetData = JSON.parse((await run('ffprobe', [
          '-v', 'error', '-cpucount', '1', '-show_packets', '-of', 'json', file,
        ], { encoding: 'utf8' })).stdout);
        const sideData = packetData.packets.flatMap((packet: { side_data_list?: unknown[] }) => packet.side_data_list ?? []);
        expect(sideData[0].skip_samples).toBe(576 + 529);
        expect(sideData.at(-1).discard_padding).toBe(padding! - 529);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
