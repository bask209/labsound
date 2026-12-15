import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { decodeFlac } from '../../src/lib/audio/flac';
import { flacSession } from '../../src/lib/encode/flac';

const run = promisify(execFile);

it.each([
  { depth: 24, mode: '24-bit', channels: 2, sampleRate: 96000, frames: 8193 },
  { depth: 16, mode: '16-bit', channels: 1, sampleRate: 44100, frames: 4096 + 293 },
  { depth: 24, mode: '24-bit', channels: 8, sampleRate: 48000, frames: 3 },
] as const)('decodes $depth-bit/$channels-channel/$frames-frame FLAC bit-exactly in FFmpeg', async (fixture) => {
  const { depth, mode, channels, sampleRate, frames } = fixture;
  const scale = 2 ** (depth - 1);
  const width = depth / 8;
  const expected = Buffer.alloc(frames * channels * width);
  const input = Array.from({ length: channels }, () => new Float32Array(frames));
  let seed = 0xa91ef143;
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < channels; c++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      // Integer codes are the fixture source. Each maps exactly into Float32.
      let code = i < 4096
        ? c === 0 ? (i < 2048 ? (seed >>> 26) - 32 : (seed >>> (32 - depth)) - scale) : 17
        : i === 8192 ? -scale : (seed >>> (32 - depth)) - scale;
      input[c][i] = code / scale;
      if (i < 3 && c === 0) {
        // Exact grid boundaries for clipping and the two signs of a half tie.
        input[c][i] = [1, -1.5 / scale, 0.5 / scale][i];
        code = [scale - 1, -1, 1][i];
      }
      expected.writeIntLE(code, (i * channels + c) * width, width);
    }
  }
  const session = flacSession(fixture, { codec: 'flac', mode });
  for (let i = 0; i < frames; i += 713) {
    await session.push(input.map((c) => c.subarray(i, i + 713)));
  }
  const result = await session.finish();
  const digest = createHash('md5').update(expected).digest('hex');
  expect(Buffer.from(result.bytes.subarray(26, 42)).toString('hex')).toBe(digest);
  expect(result.encoder.settings.clippedSamples).toBe(1);
  expect(result.encoder.settings.roundedSamples).toBe(2);
  expect(result.encoder.settings.bitDepth).toBe(depth);
  expect(result.expectedDelay).toBe(0);
  expect(result.padding).toBe(0);
  const { stats } = decodeFlac(result.bytes, { stats: true });
  if (frames === 8193) {
    expect(stats.map((frame) => frame.blockSize)).toEqual([4096, 4096, 1]);
    expect(stats[0].subframes[0].type).toBe('fixed');
    expect(stats[0].subframes[0].ricePartitionOrder).toBeGreaterThan(0);
    expect(stats[0].subframes[1].type).toBe('constant');
    expect(stats[1].subframes[0].type).toBe('verbatim');
  }
  const dir = mkdtempSync(join(tmpdir(), 'labsound-encode-flac-'));
  try {
    const file = join(dir, 'test.flac');
    writeFileSync(file, result.bytes);
    const probe = JSON.parse((await run('ffprobe', [
      '-v', 'error', '-cpucount', '1', '-show_streams', '-of', 'json', file,
    ], { encoding: 'utf8' })).stdout).streams[0];
    expect(probe.codec_name).toBe('flac');
    expect(Number(probe.sample_rate)).toBe(sampleRate);
    expect(probe.channels).toBe(channels);
    expect(Number(probe.bits_per_raw_sample)).toBe(depth);
    const ffmpeg = ['-v', 'error', '-xerror', '-nostdin', '-cpucount', '1', '-threads', '1', '-err_detect', 'crccheck', '-i', file];
    const { stdout: pcm } = await run('ffmpeg', [...ffmpeg, '-f', `s${depth}le`, 'pipe:1'], { encoding: 'buffer' });
    expect(pcm.equals(expected)).toBe(true);
    const { stdout: checksum } = await run('ffmpeg', [
      ...ffmpeg, '-c:a', `pcm_s${depth}le`, '-f', 'md5', 'pipe:1',
    ], { encoding: 'utf8' });
    expect(checksum.trim()).toBe(`MD5=${digest}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
