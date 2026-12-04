import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RATE, SECONDS, recordings, renderRecording } from './lib/sample-music.mjs';

const output = fileURLToPath(new URL('../public/audio/', import.meta.url));
const CHANNELS = 2;
const FRAMES = RATE * SECONDS;
const author = 'LabSound contributors (procedurally generated)';
const license = 'CC0-1.0';
const licenseUrl = 'https://creativecommons.org/publicdomain/zero/1.0/legalcode';
const licenseText = 'The LabSound contributors dedicate these recordings to the public domain under CC0 1.0 Universal.';
const base = ['-hide_banner', '-nostdin', '-y', '-cpucount', '1', '-threads', '1', '-filter_threads', '1', '-filter_complex_threads', '1'];
const versions = Object.fromEntries(['ffmpeg', 'ffprobe'].map((app) =>
  [app, execFileSync(app, ['-version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).split('\n')[0]]));
const scratch = mkdtempSync(join(tmpdir(), 'labsound-samples-'));

const presets = [
  ['flac', 'master.flac', 'flac', 'lossless', ['-compression_level', '8']],
  ['mp3-128', 'mp3-128.mp3', 'libmp3lame', 'cbr', ['-b:a', '128k']],
  ['mp3-320', 'mp3-320.mp3', 'libmp3lame', 'cbr', ['-b:a', '320k']],
  ['mp3-v2', 'mp3-v2.mp3', 'libmp3lame', 'vbr', ['-q:a', '2']],
  ['aac-128', 'aac-128.m4a', 'aac', 'target-bitrate', ['-b:a', '128k', '-movflags', '+faststart']],
  ['opus-64', 'opus-64.opus', 'libopus', 'vbr', ['-b:a', '64k', '-vbr', 'on']],
  ['opus-128', 'opus-128.opus', 'libopus', 'vbr', ['-b:a', '128k', '-vbr', 'on']],
  ['vorbis-q3', 'vorbis-q3.ogg', 'libvorbis', 'vbr', ['-q:a', '3']],
];

function ffmpeg(args, cwd) {
  execFileSync('ffmpeg', [...base, ...args], {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 4 * 1024 * 1024,
  });
}

function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

function writeMaster(cwd, channels, gain) {
  const size = FRAMES * CHANNELS * 3;
  const wav = Buffer.alloc(44 + size);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(CHANNELS, 22);
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * CHANNELS * 3, 28);
  wav.writeUInt16LE(CHANNELS * 3, 32);
  wav.writeUInt16LE(24, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(size, 40);
  for (let frame = 0, pos = 44; frame < FRAMES; frame++) {
    for (const channel of channels) {
      const value = Math.round(channel[frame] * gain * 2 ** 23);
      if (value < -(2 ** 23) || value >= 2 ** 23) throw new Error('Master clips during quantization');
      wav.writeIntLE(value, pos, 3);
      pos += 3;
    }
  }
  writeFileSync(join(cwd, 'master.wav'), wav);
  return { sha256: sha256(wav), pcmSha256: sha256(wav.subarray(44)), byteLength: wav.length };
}

const measureArgs = (file) => [...base, '-nostats', '-i', file, '-af', 'ebur128=peak=sample+true:framelog=verbose', '-f', 'null', '-'];

function measure(cwd, file) {
  const { stderr, status, error } = spawnSync('ffmpeg', measureArgs(file), { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 4 * 1024 * 1024 });
  if (status !== 0) throw new Error(stderr || error?.message || 'FFmpeg measurement failed');
  const text = stderr.slice(stderr.lastIndexOf('Summary:'));
  const read = (pattern) => {
    const field = text.match(pattern)?.[1];
    if (field === undefined || !Number.isFinite(Number(field))) throw new Error(`Missing measurement for ${file}: ${text}`);
    return Number(field);
  };
  return {
    integratedLufs: read(/\bI:\s+(-?[\d.]+) LUFS/),
    samplePeakDbfs: read(/Sample peak:\s+Peak:\s+(-?[\d.]+) dBFS/),
    truePeakDbtp: read(/True peak:\s+Peak:\s+(-?[\d.]+) dBFS/),
  };
}

function timing(cwd, file) {
  const args = ['-v', 'error', '-cpucount', '1', '-show_streams', '-show_packets', '-show_entries',
    'stream=codec_name,sample_rate,channels,bits_per_raw_sample,bit_rate:packet=side_data_list:packet_side_data=side_data_type,skip_samples,discard_padding',
    '-of', 'json', file];
  const probe = JSON.parse(execFileSync('ffprobe', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 4 * 1024 * 1024 }));
  const [stream] = probe.streams;
  const events = (probe.packets ?? []).flatMap((packet) => packet.side_data_list ?? []).filter((entry) => entry.side_data_type === 'Skip Samples');
  const sum = (field) => events.some((entry) => field in entry)
    ? events.reduce((total, entry) => total + Number(entry[field] ?? 0), 0) : null;
  return {
    args, codec: stream.codec_name, sampleRate: Number(stream.sample_rate), channels: stream.channels,
    bitsPerSample: Number(stream.bits_per_raw_sample) || null,
    streamBitrateBps: Number(stream.bit_rate) || null,
    decodedDelayFrames: sum('skip_samples'),
    decodedPaddingFrames: sum('discard_padding'),
  };
}

function encode(cwd, [id, file, encoder, bitrateMode, options]) {
  const args = ['-i', 'master.wav', '-map', '0:a:0', '-map_metadata', '-1', '-c:a', encoder,
    '-threads', '1', '-flags:a', '+bitexact', '-fflags', '+bitexact', ...options, file];
  ffmpeg(args, cwd);
  const bytes = readFileSync(join(cwd, file));
  const measurements = measure(cwd, file);
  const { args: probeArgs, ...metadata } = timing(cwd, file);
  return {
    id, file, encoder, encoderVersion: versions.ffmpeg, encoderArgs: [...base, ...args],
    bitrateMode, effectiveFileBitrateBps: Math.round(bytes.length * 8 / SECONDS),
    byteLength: bytes.length, sha256: sha256(bytes), ...metadata, ...measurements,
    ffprobeArgs: probeArgs, loudnessArgs: measureArgs(file),
  };
}

function buildClip(recording) {
  const cwd = join(scratch, recording.id);
  mkdirSync(cwd);
  const channels = renderRecording(recording);
  let peak = 0;
  for (const channel of channels) for (const sample of channel) peak = Math.max(peak, Math.abs(sample));
  const initialGain = 0.77 / peak;
  writeMaster(cwd, channels, initialGain);
  const initial = measure(cwd, 'master.wav');
  let gain = initialGain * 10 ** (Math.min(recording.targetLufs - initial.integratedLufs, -1.8 - initial.truePeakDbtp) / 20);
  let source, measurements, variants;
  for (let attempt = 0; attempt < 3; attempt++) {
    source = writeMaster(cwd, channels, gain);
    measurements = measure(cwd, 'master.wav');
    variants = presets.map((preset) => encode(cwd, preset));
    const peak = Math.max(measurements.truePeakDbtp, ...variants.map((item) => item.truePeakDbtp));
    if (peak <= -1.1) break;
    if (attempt === 2) throw new Error(`True peak budget exceeded for ${recording.id}: ${peak} dBTP`);
    gain *= 10 ** ((-1.2 - peak) / 20);
  }
  const decodedPcm = execFileSync('ffmpeg', [...base, '-loglevel', 'error', '-i', 'master.flac',
    '-c:a', 'pcm_s24le', '-threads', '1', '-f', 's24le', 'pipe:1'], { cwd, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 4 * 1024 * 1024 });
  if (sha256(decodedPcm) !== source.pcmSha256) throw new Error(`FLAC master mismatch for ${recording.id}`);
  console.log(`${recording.id}  ${measurements.integratedLufs} LUFS  ${measurements.truePeakDbtp} dBTP  ${variants.length} variants`);
  const url = (file) => `/audio/${recording.id}/${file}`;
  return {
    id: recording.id, author, attribution: author, license, licenseUrl, licenseText,
    sourceUrl: url('master.flac'), concept: recording.concept,
    source: { ...source, container: 'wav', sampleRate: RATE, bitsPerSample: 24, channels: CHANNELS,
      frames: FRAMES, ...measurements, loudnessArgs: measureArgs('master.wav'),
      generator: 'scripts/lib/sample-music.mjs', seed: recording.seed, targetLufs: recording.targetLufs,
      masterGainDb: 20 * Math.log10(gain) },
    region: { start: 0, end: FRAMES, sampleRate: RATE },
    variants: variants.map(({ file, ...variant }) => ({ ...variant, url: url(file) })),
  };
}

try {
  const clips = recordings.map(buildClip);
  // Keep the real-recording clips built by scripts/library/build-real.mjs (they carry a `kind`).
  let real = [];
  try { real = JSON.parse(readFileSync(join(output, 'manifest.json'), 'utf8')).clips.filter((c) => c.kind); } catch { /* first build */ }
  const manifest = JSON.stringify({ version: 1, ffmpeg: versions.ffmpeg, ffprobe: versions.ffprobe, clips: [...clips, ...real] }, null, 2) + '\n';
  const assets = clips.flatMap((clip) => clip.variants.map((variant) => ({ ...variant, clip: clip.id })));
  const total = assets.reduce((bytes, variant) => bytes + variant.byteLength, Buffer.byteLength(manifest));
  if (total >= 40_000_000 || assets.some((variant) => variant.byteLength >= 10 * 2 ** 20)) {
    throw new Error('Sample library exceeds static asset budgets');
  }
  for (const { clip, url } of assets) {
    const file = url.split('/').at(-1);
    mkdirSync(join(output, clip), { recursive: true });
    copyFileSync(join(scratch, clip, file), join(output, clip, file));
  }
  writeFileSync(join(output, 'manifest.json'), manifest);
  console.log(`Wrote ${clips.length} clips, ${assets.length} audio files and manifest (${total} bytes total)`);
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
