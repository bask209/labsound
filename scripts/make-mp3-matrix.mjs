// Regenerate the CC0 synthetic MP3 fixtures with FFmpeg and ffprobe.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = fileURLToPath(new URL('../fixtures/media/mp3-matrix/', import.meta.url));
mkdirSync(directory, { recursive: true });

function run(tool, args) {
  return execFileSync(tool, args, { cwd: directory, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 8 * 1024 * 1024 });
}

function source(frames) {
  const pcm = Buffer.alloc(frames * 4);
  let state = 0x4d595df4;
  for (let i = 0; i < frames; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) | 0;
    const gain = i % 8192 < 4096 ? 0.18 : 0.7;
    pcm.writeInt16LE(Math.round(gain * ((state >> 17) + 9000 * Math.sin(i * 0.17))), i * 4);
    pcm.writeInt16LE(Math.round(gain * ((state << 12 >> 17) + 9000 * Math.sin(i * 0.25))), i * 4 + 2);
  }
  return pcm;
}

function readGaplessTag(metadata) {
  // ffprobe's first audio packet bounds the metadata frame, outside the coded PCM.
  const offset = metadata.indexOf('Xing') >= 0 ? metadata.indexOf('Xing') : metadata.indexOf('Info');
  if (offset < 0) throw new Error('Missing expected Xing/Info frame');
  const flags = metadata.readUInt32BE(offset + 4);
  const extension = offset + 8 + [4, 4, 100, 4].reduce((sum, size, i) => sum + ((flags >> i & 1) * size), 0);
  const timing = metadata.readUIntBE(extension + 21, 3);
  return {
    header: metadata.toString('ascii', offset, offset + 4),
    encoder: metadata.toString('ascii', extension, extension + 9),
    timingHex: timing.toString(16).padStart(6, '0'),
    encoderDelay: timing >>> 12,
    encoderPadding: timing & 0xfff,
  };
}

function fixture(input, sampleRate, duration, sourceFrames, bitrateMode, tagged) {
  const name = `${sampleRate}-${duration}-${bitrateMode}-${tagged ? 'tagged' : 'untagged'}.mp3`;
  writeFileSync(input, source(sourceFrames));
  run('ffmpeg', [
    '-v', 'error', '-nostdin', '-y', '-cpucount', '1', '-threads', '1', '-filter_threads', '1',
    '-f', 's16le', '-ar', String(sampleRate), '-ac', '2', '-i', input,
    '-map_metadata', '-1', '-c:a', 'libmp3lame', '-threads', '1', '-fflags', '+bitexact',
    ...(bitrateMode === 'cbr' ? ['-b:a', '128k'] : ['-q:a', '2']),
    '-write_xing', tagged ? '1' : '0', name,
  ]);

  const bytes = readFileSync(join(directory, name));
  const { packets, streams: [stream] } = JSON.parse(run('ffprobe', [
    '-v', 'error', '-cpucount', '1', '-select_streams', 'a:0', '-show_packets', '-show_streams',
    '-show_entries', 'stream=time_base,start_time,sample_rate,channels:packet=pos,duration,side_data_list:packet_side_data=side_data_type,skip_samples,discard_padding',
    '-of', 'json', name,
  ]));
  const [numerator, denominator] = stream.time_base.split('/').map(Number);
  const rawFrames = packets.reduce((total, packet) => total + packet.duration, 0) * numerator * sampleRate / denominator;
  const edits = packets.flatMap((packet) => packet.side_data_list ?? []).filter((side) => side.side_data_type === 'Skip Samples');
  const startSkip = edits.reduce((total, side) => total + side.skip_samples, 0);
  const endDiscard = edits.reduce((total, side) => total + side.discard_padding, 0);
  const audioOffset = Number(packets[0].pos);
  const tag = tagged ? readGaplessTag(bytes.subarray(0, audioOffset)) : null;

  const decoded = run('ffmpeg', [
    '-v', 'error', '-nostdin', '-cpucount', '1', '-threads', '1', '-filter_threads', '1', '-i', name,
    '-c:a', 'pcm_f32le', '-f', 'f32le', 'pipe:1',
  ]);
  const decodedFrames = decoded.length / (4 * stream.channels);
  if (!Number.isInteger(rawFrames) || Number(stream.sample_rate) !== sampleRate ||
      stream.channels !== 2 || Math.round(Number(stream.start_time) * sampleRate) !== startSkip ||
      decodedFrames !== rawFrames - startSkip - endDiscard ||
      (tag ? decodedFrames !== sourceFrames || startSkip - tag.encoderDelay !== 529 || tag.encoderPadding - endDiscard !== 529
        : edits.length !== 0)) {
    throw new Error(`Inconsistent FFmpeg timing for ${name}`);
  }
  return {
    name, sampleRate, channels: stream.channels, bitrateMode, duration, sourceFrames,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    codedSha256: createHash('sha256').update(bytes.subarray(audioOffset)).digest('hex'),
    rawFrames, tag,
    ffprobe: { startTime: stream.start_time, startSkip, endDiscard }, decodedFrames,
  };
}

const fixtures = [];
const temporary = mkdtempSync(join(tmpdir(), 'labsound-mp3-matrix-'));
try {
  const input = join(temporary, 'source.s16le');
  for (const sampleRate of [44100, 48000]) {
    for (const [duration, frames] of [['short', 997], ['long', 2 * sampleRate + 353]]) {
      for (const mode of ['cbr', 'vbr']) {
        const tagged = fixture(input, sampleRate, duration, frames, mode, true);
        const untagged = fixture(input, sampleRate, duration, frames, mode, false);
        if (tagged.codedSha256 !== untagged.codedSha256) {
          throw new Error(`MP3 audio frames differ after removing the tag from ${tagged.name}`);
        }
        fixtures.push(tagged, untagged);
      }
    }
  }
  // A 529-sample length deficit can represent either head or tail trim.
  fixtures.push(fixture(input, 44100, 'ambiguous', 670, 'cbr', true));
} finally {
  rmSync(temporary, { recursive: true });
}

const manifest = {
  license: 'CC0-1.0',
  ffmpeg: run('ffmpeg', ['-version']).toString().split('\n')[0],
  ffprobe: run('ffprobe', ['-version']).toString().split('\n')[0],
  fixtures,
};
writeFileSync(join(directory, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`Generated ${fixtures.length} MP3 fixtures.`);
