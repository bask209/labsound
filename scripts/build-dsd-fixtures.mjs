// Builds small, deterministic DSD64 examples with the project's educational order-2 model.
// Run with Node 24 as: node --experimental-transform-types scripts/build-dsd-fixtures.mjs
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createDeltaSigma } from '../src/lib/dsd/modulator.ts';

const root = new URL('../', import.meta.url);
const directory = new URL('public/audio/dsd/', root);
const master = new URL('public/audio/piano-nocturne/master.flac', root);
const fsDsd = 2822400;
const blockSize = 4096;
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const run = promisify(execFile);
const fixtures = [];

function modulate(sampleCount, channels, sampleAt) {
  return Array.from({ length: channels }, (_, channel) => {
    const write = createDeltaSigma(2);
    const bytes = Buffer.alloc(sampleCount / 8);
    for (let i = 0; i < bytes.length; i++) {
      let value = 0;
      for (let j = 0; j < 8; j++) value |= write(sampleAt(channel, 8 * i + j)) << j;
      bytes[i] = value;
    }
    return bytes;
  });
}

function writeDsf(planar) {
  const blocks = Math.ceil(planar[0].length / blockSize);
  const file = Buffer.alloc(92 + blocks * blockSize * planar.length);
  file.write('DSD ', 0);
  file.writeBigUInt64LE(28n, 4);
  file.writeBigUInt64LE(BigInt(file.length), 12);
  file.write('fmt ', 28);
  file.writeBigUInt64LE(52n, 32);
  file.writeUInt32LE(1, 40);
  file.writeUInt32LE(planar.length, 48); // channel type 1 (mono) or 2 (stereo)
  file.writeUInt32LE(planar.length, 52);
  file.writeUInt32LE(fsDsd, 56);
  file.writeUInt32LE(1, 60); // LSB-first
  file.writeBigUInt64LE(BigInt(planar[0].length * 8), 64);
  file.writeUInt32LE(blockSize, 72);
  file.write('data', 80);
  file.writeBigUInt64LE(BigInt(file.length - 80), 84);
  for (let block = 0; block < blocks; block++) {
    for (const [channel, bytes] of planar.entries()) {
      bytes.copy(file, 92 + (block * planar.length + channel) * blockSize,
        block * blockSize, Math.min(bytes.length, (block + 1) * blockSize));
    }
  }
  return file;
}

function dffChunk(tag, data) {
  const chunk = Buffer.alloc(12 + data.length + data.length % 2);
  chunk.write(tag, 0);
  chunk.writeBigUInt64BE(BigInt(data.length), 4);
  data.copy(chunk, 12);
  return chunk;
}

const reversedByte = Uint8Array.from({ length: 256 }, (_, value) => {
  let reversed = 0;
  for (let i = 0; i < 8; i++) reversed = (reversed << 1) | ((value >> i) & 1);
  return reversed;
});

function writeDff(planar) {
  const rate = Buffer.alloc(4);
  rate.writeUInt32BE(fsDsd);
  const channels = Buffer.alloc(2 + 4 * planar.length);
  channels.writeUInt16BE(planar.length);
  channels.write(planar.length === 1 ? 'C   ' : 'SLFTSRGT', 2);
  const compression = Buffer.concat([Buffer.from('DSD '), Buffer.of(14), Buffer.from('not compressed')]);
  const properties = Buffer.concat([Buffer.from('SND '), dffChunk('FS  ', rate),
    dffChunk('CHNL', channels), dffChunk('CMPR', compression)]);
  const audio = Buffer.alloc(planar.length * planar[0].length);
  for (let i = 0; i < planar[0].length; i++) {
    for (let channel = 0; channel < planar.length; channel++) {
      audio[i * planar.length + channel] = reversedByte[planar[channel][i]];
    }
  }
  return dffChunk('FRM8', Buffer.concat([
    Buffer.from('DSD '), dffChunk('FVER', Buffer.of(1, 5, 0, 0)),
    dffChunk('PROP', properties), dffChunk('DSD ', audio),
  ]));
}

function save(id, planar, source) {
  const files = ['dsf', 'dff'].map((ext) => {
    const bytes = ext === 'dsf' ? writeDsf(planar) : writeDff(planar);
    const name = `${id}.${ext}`;
    writeFileSync(new URL(name, directory), bytes);
    return { url: `/audio/dsd/${name}`, bytes: bytes.length, sha256: sha256(bytes) };
  });
  fixtures.push({ id, channels: planar.length, sampleCount: planar[0].length * 8, source, files });
}

mkdirSync(directory, { recursive: true });
save('sine-1khz', modulate(fsDsd, 1, (_, i) => 0.25 * Math.sin(2 * Math.PI * 1000 * i / fsDsd)), {
  frequencyHz: 1000, modulationPeak: 0.25, durationSeconds: 1,
  attribution: 'LabSound contributors', license: 'CC0-1.0',
});

const durationSeconds = 2;
const filter = 'aresample=352800:filter_size=64:cutoff=0.96';
const decodeArgs = ['-v', 'error', '-nostdin', '-cpucount', '1', '-threads', '1', '-filter_threads', '1',
  '-i', fileURLToPath(master), '-af', filter, '-t', String(durationSeconds), '-c:a', 'pcm_f32le', '-f', 'f32le', 'pipe:1'];
const { stdout: raw } = await run('ffmpeg', decodeArgs, { encoding: 'buffer', maxBuffer: 8 * 1024 * 1024 });
const channels = 2;
const pcmRate = 352800;
const pcmFrames = pcmRate * durationSeconds;
if (raw.length !== pcmFrames * channels * 4) throw new Error(`Unexpected piano PCM size: ${raw.length}`);
const modulatePiano = (channel, i) => {
  const frame = Math.floor(i / 8);
  const left = raw.readFloatLE((frame * channels + channel) * 4);
  const right = raw.readFloatLE((Math.min(frame + 1, pcmFrames - 1) * channels + channel) * 4);
  return 0.5 * (left + (right - left) * (i % 8 / 8));
};
const { stdout: version } = await run('ffmpeg', ['-version']);
save('piano-nocturne', modulate(fsDsd * durationSeconds, channels, modulatePiano), {
  url: '/audio/piano-nocturne/master.flac', sha256: sha256(readFileSync(master)),
  attribution: 'LabSound contributors (procedurally generated)', license: 'CC0-1.0',
  startSeconds: 0, durationSeconds, ffmpeg: version.split('\n')[0],
  filter, pcmRate, interpolationRatio: 8, inputGain: 0.5,
});

writeFileSync(new URL('manifest.json', directory), JSON.stringify({
  sampleRate: fsDsd, model: 'LabSound educational order-2 error-feedback delta-sigma', fixtures,
}, null, 2) + '\n');
for (const { id, files } of fixtures) console.log(`${id} ${files.map(({ bytes }) => bytes).join(' / ')} bytes (DSF / DFF)`);
