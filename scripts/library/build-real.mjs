// Builds the curated real-recording part of the library (spec/15 §10) from verified originals.
// Usage: node scripts/library/build-real.mjs        (originals in fixtures/datasets/real-v2/raw, see sources.json)
//        node scripts/library/build-real.mjs --metadata-only   (refreshes the manifest without decoding or encoding)
// Deterministic: single-threaded FFmpeg, fixed rules, no randomness. Rebuilding gives identical bytes.
// Processing per item: verify the original's SHA-256 → decode + resample to 48 kHz stereo float (soxr, precision 28)
// → choose one 12 s excerpt by a fixed loudness rule → constant gain so every variant stays ≤ −1.1 dBTP and the master
// sits near the synthetic library's level → 20 ms raised-cosine fades → 24-bit master → the same 8 encodes as
// build-samples.mjs. No EQ, denoising, limiting or loudness normalization beyond that one constant gain.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import approved from './approved.json' with { type: 'json' };
import { ITEMS } from './real-items.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const output = join(root, 'public/audio/');
const raw = 'fixtures/datasets/real-v2/raw';
const sources = new Map(JSON.parse(readFileSync(join(root, 'scripts/library/sources.json'), 'utf8')).items
  .map((source) => [source.id, source]));
const metadataOnly = process.argv.includes('--metadata-only');
const RATE = 48000, SECONDS = 12, FRAMES = RATE * SECONDS, CHANNELS = 2, FADE = Math.round(0.02 * RATE);
const TARGET_LUFS = -18;
const base = ['-hide_banner', '-nostdin', '-y', '-cpucount', '1', '-threads', '1', '-filter_threads', '1', '-filter_complex_threads', '1'];
const versions = Object.fromEntries((metadataOnly ? [] : ['ffmpeg', 'ffprobe']).map((app) =>
  [app, execFileSync(app, ['-version'], { encoding: 'utf8' }).split('\n')[0]]));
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
const sha256 = (b) => createHash('sha256').update(b).digest('hex');
const ffmpeg = (args, cwd) => execFileSync('ffmpeg', [...base, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 30 });
const measureArgs = (file) => [...base, '-nostats', '-i', file, '-af', 'ebur128=peak=sample+true:framelog=verbose', '-f', 'null', '-'];
function measure(cwd, file) {
  const { stderr, status } = spawnSync('ffmpeg', measureArgs(file), { cwd, encoding: 'utf8', maxBuffer: 64 << 20 });
  if (status !== 0) throw new Error(stderr);
  const text = stderr.slice(stderr.lastIndexOf('Summary:'));
  const read = (re) => { const v = Number(text.match(re)?.[1]); if (!Number.isFinite(v)) throw new Error(`measure ${file}`); return v; };
  return { integratedLufs: read(/\bI:\s+(-?[\d.]+) LUFS/), samplePeakDbfs: read(/Sample peak:\s+Peak:\s+(-?[\d.]+) dBFS/), truePeakDbtp: read(/True peak:\s+Peak:\s+(-?[\d.]+) dBFS/) };
}
function timing(cwd, file) {
  const args = ['-v', 'error', '-cpucount', '1', '-show_streams', '-show_packets', '-show_entries',
    'stream=codec_name,sample_rate,channels,bits_per_raw_sample,bit_rate:packet=side_data_list:packet_side_data=side_data_type,skip_samples,discard_padding', '-of', 'json', file];
  const probe = JSON.parse(execFileSync('ffprobe', args, { cwd, encoding: 'utf8', maxBuffer: 64 << 20 }));
  const [s] = probe.streams;
  const ev = (probe.packets ?? []).flatMap((p) => p.side_data_list ?? []).filter((e) => e.side_data_type === 'Skip Samples');
  const sum = (f) => ev.some((e) => f in e) ? ev.reduce((t, e) => t + Number(e[f] ?? 0), 0) : null;
  return { args, codec: s.codec_name, sampleRate: Number(s.sample_rate), channels: s.channels, bitsPerSample: Number(s.bits_per_raw_sample) || null,
    streamBitrateBps: Number(s.bit_rate) || null, decodedDelayFrames: sum('skip_samples'), decodedPaddingFrames: sum('discard_padding') };
}
function encode(cwd, [id, file, encoder, bitrateMode, options]) {
  const args = ['-i', 'master.wav', '-map', '0:a:0', '-map_metadata', '-1', '-c:a', encoder, '-threads', '1', '-flags:a', '+bitexact', '-fflags', '+bitexact', ...options, file];
  ffmpeg(args, cwd);
  const bytes = readFileSync(join(cwd, file));
  const { args: probeArgs, ...meta } = timing(cwd, file);
  return { id, file, encoder, encoderVersion: versions.ffmpeg, encoderArgs: [...base, ...args], bitrateMode,
    effectiveFileBitrateBps: Math.round(bytes.length * 8 / SECONDS), byteLength: bytes.length, sha256: sha256(bytes),
    ...meta, ...measure(cwd, file), ffprobeArgs: probeArgs, loudnessArgs: measureArgs(file) };
}

function decodeArguments(inputs) {
  return inputs.length === 2
    ? ['-i', inputs[0], '-i', inputs[1], '-filter_complex', '[0:a][1:a]join=inputs=2:channel_layout=stereo,aresample=48000:resampler=soxr:precision=28', '-ac', '2']
    : ['-i', inputs[0], '-af', 'aresample=48000:resampler=soxr:precision=28', '-ac', '2'];
}

/** Decode one or two (L/R) inputs to 48 kHz stereo float32 with soxr. Mono becomes identical L/R. */
function decode(args) {
  const pcm = ffmpeg([...args, '-f', 'f32le', '-c:a', 'pcm_f32le', 'pipe:1'], root);
  const all = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4);
  const n = all.length / 2, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = all[2 * i]; R[i] = all[2 * i + 1]; }
  return [L, R];
}

const excerptRule = 'Score 12.6 s windows of 126 × 100 ms RMS frames starting at or after skipSeconds by mean frame dB. Reject windows whose lowest 10-frame mean is more than 14 dB below the window mean. Keep the highest mean (earliest within 1e-9 dB). From the winning start through +500 ms, at 10 ms steps, start the excerpt at the lowest-energy 10 ms block. End exactly 576,000 frames later. The logged mean is for the search window. Apply 20 ms raised-cosine fades.';

function chooseExcerpt([L, R], skip) {
  const hop = RATE / 10, frames = Math.floor(L.length / hop), db = new Float64Array(frames);
  for (let f = 0; f < frames; f++) { let s = 0; for (let i = f * hop; i < (f + 1) * hop; i++) s += (L[i] * L[i] + R[i] * R[i]) / 2; db[f] = 10 * Math.log10(s / hop + 1e-12); }
  const win = SECONDS * 10 + 6, first = Math.ceil(skip * 10);
  let best = -1, bestMean = -Infinity;
  for (let s = first; s + win <= frames; s++) {
    let mean = 0; for (let f = s; f < s + win; f++) mean += db[f]; mean /= win;
    let minSec = Infinity; for (let f = s; f + 10 <= s + win; f++) { let m = 0; for (let k = 0; k < 10; k++) m += db[f + k]; minSec = Math.min(minSec, m / 10); }
    if (minSec < mean - 14) continue;
    if (mean > bestMean + 1e-9) { bestMean = mean; best = s; }
  }
  if (best < 0) throw new Error('no excerpt satisfies the rule');
  const quiet = (center) => { let at = center, low = Infinity; const w = RATE / 100;
    for (let c = center - RATE / 4; c <= center + RATE / 4; c += w) { if (c < 0 || c + w > L.length) continue; let s = 0; for (let i = c; i < c + w; i++) s += L[i] * L[i] + R[i] * R[i]; if (s < low) { low = s; at = c; } }
    return Math.round(at); };
  const start = quiet(best * hop + RATE / 4);
  return { start, end: start + FRAMES, meanDb: bestMean };
}

function writeMaster(cwd, [L, R], start, gain) {
  const size = FRAMES * CHANNELS * 3, wav = Buffer.alloc(44 + size);
  wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(CHANNELS, 22); wav.writeUInt32LE(RATE, 24); wav.writeUInt32LE(RATE * CHANNELS * 3, 28); wav.writeUInt16LE(CHANNELS * 3, 32);
  wav.writeUInt16LE(24, 34); wav.write('data', 36); wav.writeUInt32LE(size, 40);
  for (let f = 0, pos = 44; f < FRAMES; f++) {
    const fade = f < FADE ? 0.5 - 0.5 * Math.cos(Math.PI * f / FADE) : f >= FRAMES - FADE ? 0.5 - 0.5 * Math.cos(Math.PI * (FRAMES - 1 - f) / FADE) : 1;
    for (const ch of [L, R]) {
      const v = Math.round(ch[start + f] * gain * fade * 2 ** 23);
      if (v < -(2 ** 23) || v >= 2 ** 23) throw new Error('master clips');
      wav.writeIntLE(v, pos, 3); pos += 3;
    }
  }
  writeFileSync(join(cwd, 'master.wav'), wav);
  return { sha256: sha256(wav), pcmSha256: sha256(wav.subarray(44)), byteLength: wav.length };
}

function originalFiles(src) {
  return Object.entries(src.sha256).map(([file, hash]) => ({
    path: file.includes('/') ? join(raw, file) : join(raw, src.id, file),
    hash,
  }));
}

function clipMetadata(item, src) {
  const { id, performer, title, license, basis, upstreamUrl, native, declarant, rights, session, training, referenceGrade, stereoScoring } = src;
  return {
    id, kind: item.kind, referenceGrade, stereoScoring, title, author: performer, attribution: item.attribution,
    license, licenseUrl: item.licenseUrl, licenseText: item.licenseText, publicDomainBasis: basis,
    sourcePage: src.source, upstreamUrl, native, declarant, rights, session, training,
    sourceUrl: `/audio/${id}/master.flac`, caveats: [src.caveat, item.note].filter(Boolean).join(' ') || null,
    concept: item.concept,
    ...(item.credit && { credit: item.credit }),
  };
}

function refreshMetadata(clip, item, src) {
  const decodeArgs = decodeArguments(originalFiles(src).map(({ path }) => path));
  return {
    ...clip,
    ...clipMetadata(item, src),
    source: { ...clip.source, decodeArgs: [...base, ...decodeArgs], excerpt: { ...clip.source.excerpt, rule: excerptRule } },
  };
}

function build(item, src, scratch) {
  const inputs = originalFiles(src).map(({ path, hash }) => {
    const p = join(root, path);
    if (!existsSync(p)) throw new Error(`missing original ${p}`);
    if (sha256(readFileSync(p)) !== hash) throw new Error(`SHA-256 mismatch for ${p}`);
    return path;
  });
  const decodeArgs = decodeArguments(inputs);
  const [L, R] = decode(decodeArgs);
  const { start, meanDb } = chooseExcerpt([L, R], item.skipSeconds ?? 1);
  const cwd = join(scratch, item.id); mkdirSync(cwd);
  let peak = 0; for (let i = start; i < start + FRAMES; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
  let gain = 0.5 / peak;
  writeMaster(cwd, [L, R], start, gain);
  const first = measure(cwd, 'master.wav');
  gain *= 10 ** (Math.min(TARGET_LUFS - first.integratedLufs, -1.8 - first.truePeakDbtp) / 20);
  let source, measurements, variants;
  for (let attempt = 0; attempt < 3; attempt++) {
    source = writeMaster(cwd, [L, R], start, gain);
    measurements = measure(cwd, 'master.wav');
    variants = presets.map((p) => encode(cwd, p));
    const pk = Math.max(measurements.truePeakDbtp, ...variants.map((v) => v.truePeakDbtp));
    if (pk <= -1.1) break;
    if (attempt === 2) throw new Error(`true peak ${pk} for ${item.id}`);
    gain *= 10 ** ((-1.2 - pk) / 20);
  }
  const decoded = ffmpeg(['-loglevel', 'error', '-i', 'master.flac', '-c:a', 'pcm_s24le', '-f', 's24le', 'pipe:1'], cwd);
  if (sha256(decoded) !== source.pcmSha256) throw new Error(`FLAC mismatch ${item.id}`);
  const url = (file) => `/audio/${item.id}/${file}`;
  console.log(`${item.id}  excerpt ${(start / RATE).toFixed(2)}–${((start + FRAMES) / RATE).toFixed(2)} s  ${measurements.integratedLufs} LUFS  ${measurements.truePeakDbtp} dBTP`);
  return {
    ...clipMetadata(item, src),
    source: { ...source, container: 'wav', sampleRate: RATE, bitsPerSample: 24, channels: CHANNELS, frames: FRAMES, ...measurements,
      loudnessArgs: measureArgs('master.wav'), originalSha256: src.sha256, decodeArgs: [...base, ...decodeArgs],
      excerpt: { startSeconds: +(start / RATE).toFixed(6), endSeconds: +((start + FRAMES) / RATE).toFixed(6), meanDb: +meanDb.toFixed(2),
        rule: excerptRule, skipSeconds: item.skipSeconds ?? 1 },
      masterGainDb: +(20 * Math.log10(gain)).toFixed(4), targetLufs: TARGET_LUFS, processing: 'constant gain only; no EQ, denoise, limiting or dynamic processing' },
    region: { start: 0, end: FRAMES, sampleRate: RATE },
    variants: variants.map(({ file, ...v }) => ({ ...v, url: url(file) })),
  };
}

const manifestPath = join(output, 'manifest.json');
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
const only = process.argv.slice(2).filter((arg) => arg !== '--metadata-only');
for (const id of only) {
  if (!approved.includes(id)) throw new Error(`Not approved for public audio: ${id}`);
}
const selected = ITEMS.filter((item) => approved.includes(item.id) && (!only.length || only.includes(item.id)));
const byId = new Map(manifest.clips.filter((clip) => !clip.kind || approved.includes(clip.id)).map((clip) => [clip.id, clip]));
for (const { id } of selected) {
  if (sources.get(id)?.publication !== 'approved') throw new Error(`Missing approved source ledger entry: ${id}`);
}
if (metadataOnly) {
  for (const item of selected) {
    const clip = byId.get(item.id);
    if (!clip) throw new Error(`No existing audio manifest entry for ${item.id}`);
    byId.set(item.id, refreshMetadata(clip, item, sources.get(item.id)));
  }
  console.log(`Refreshed metadata for ${selected.length} real clips`);
} else {
  const scratch = mkdtempSync(join(tmpdir(), 'labsound-real-'));
  try {
    const built = selected.map((item) => build(item, sources.get(item.id), scratch));
    for (const clip of built) {
      const destination = join(output, clip.id);
      mkdirSync(destination, { recursive: true });
      for (const v of clip.variants) {
        const file = v.url.split('/').at(-1);
        copyFileSync(join(scratch, clip.id, file), join(destination, file));
      }
      byId.set(clip.id, clip);
    }
    const bytes = built.reduce((t, c) => t + c.variants.reduce((s, v) => s + v.byteLength, 0), 0);
    console.log(`Built ${built.length} real clips (${(bytes / 2 ** 20).toFixed(1)} MiB)`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
manifest.clips = [...byId.values()];
writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
