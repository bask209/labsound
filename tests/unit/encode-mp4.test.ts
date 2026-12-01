import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { AacMp4 } from '../../src/lib/encode/mp4';

const run = promisify(execFile);

it('muxes independent FFmpeg AAC packets with and without declared priming', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'labsound-aac-mp4-'));
  try {
    const sampleRate = 48000;
    const frames = 48137;
    const input = Buffer.alloc(frames * 2 * 4);
    for (let i = 0; i < frames; i++) {
      const t = i / sampleRate;
      input.writeFloatLE(0.4 * Math.sin(2 * Math.PI * (337 * t + 120 * t * t)), i * 8);
      input.writeFloatLE(0.3 * Math.sin(2 * Math.PI * (521 * t + 150 * t * t)), i * 8 + 4);
    }
    const inputPath = join(dir, 'input.f32');
    writeFileSync(inputPath, input);
    const ffmpeg = async (args: string[]) => (await run('ffmpeg', [
      '-v', 'error', '-nostdin', '-cpucount', '1', '-threads', '1', ...args,
    ], { encoding: 'buffer', timeout: 5000 })).stdout;
    const adts = await ffmpeg([
      '-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', inputPath, '-c:a', 'aac', '-b:a', '128k',
      '-f', 'adts', 'pipe:1',
    ]);
    const timed = new AacMp4({ sampleRate, channels: 2, frames }, 128000);
    const untimed = new AacMp4({ sampleRate, channels: 2, frames }, 128000);
    const config = Uint8Array.of(0x11, 0x90); // AAC-LC, 48 kHz, stereo.
    timed.start(config);
    untimed.start(config);
    let packetIndex = 0;
    for (let i = 0; i < adts.length;) {
      expect(adts.readUInt16BE(i) & 0xfff1).toBe(0xfff1);
      const size = (adts[i + 3] & 3) * 2048 + adts[i + 4] * 8 + (adts[i + 5] >>> 5);
      expect(size).toBeGreaterThan(7);
      expect(i + size).toBeLessThanOrEqual(adts.length);
      const packet = adts.subarray(i + 7, i + size);
      const micros = (frame: number) => Math.round(frame * 1024 / sampleRate * 1e6);
      timed.append(packet, micros(packetIndex - 1));
      untimed.append(packet, micros(packetIndex));
      packetIndex++;
      i += size;
    }
    const result = timed.finish();
    expect(result.expectedDelay).toBe(1024);
    expect(result.padding).toBe(1024 * packetIndex - 1024 - frames);
    const undeclared = untimed.finish();
    expect(undeclared.expectedDelay).toBeUndefined();
    expect(undeclared.padding).toBeUndefined();
    const file = join(dir, 'timed.m4a');
    writeFileSync(file, result.bytes);
    writeFileSync(join(dir, 'untimed.m4a'), undeclared.bytes);

    const probe = async (path: string) => JSON.parse((await run('ffprobe', [
      '-v', 'error', '-cpucount', '1', '-show_streams', '-show_packets', '-of', 'json', path,
    ], { encoding: 'utf8', timeout: 5000 })).stdout);
    const { streams: [stream], packets } = await probe(file);
    expect(stream.codec_name).toBe('aac');
    expect(Number(stream.sample_rate)).toBe(sampleRate);
    expect(stream.channels).toBe(2);
    expect(stream.duration_ts).toBe(frames);
    expect(packets[0].side_data_list[0].skip_samples).toBe(1024);
    expect((await probe(join(dir, 'untimed.m4a'))).streams[0].duration_ts).toBe(packetIndex * 1024);
    const pcm = await ffmpeg(['-i', file, '-f', 'f32le', 'pipe:1']);
    expect(pcm.length).toBeGreaterThanOrEqual(input.length);
    expect(pcm.length).toBeLessThan(input.length + 1024 * 8);
    let power = 0;
    let error = 0;
    for (let pos = 8192; pos < input.length - 8192; pos += 4) {
      const x = input.readFloatLE(pos);
      power += x * x;
      error += (x - pcm.readFloatLE(pos)) ** 2;
    }
    expect(10 * Math.log10(error / power)).toBeLessThan(-19);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
