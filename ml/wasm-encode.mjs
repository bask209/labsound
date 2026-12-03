import { readFile, writeFile } from 'node:fs/promises';
import { createEncoder } from 'wasm-media-encoders';

const [input, rate, count, codec, output] = process.argv.slice(2);
const sampleRate = Number(rate), channels = Number(count);
const data = await readFile(input);
const pcm = new Float32Array(data.buffer, data.byteOffset, data.byteLength / 4);
const path = new URL(import.meta.resolve(`wasm-media-encoders/wasm/${codec}`));
const wasm = await readFile(path);
const encoder = await createEncoder(codec === 'mp3' ? 'audio/mpeg' : 'audio/ogg', wasm);
encoder.configure({ sampleRate, channels, vbrQuality: 4 });
const planar = Array.from({ length: channels }, (_, ch) =>
  Float32Array.from({ length: pcm.length / channels }, (_, i) => pcm[i * channels + ch]));
await writeFile(output, Buffer.concat([Buffer.from(encoder.encode(planar)), Buffer.from(encoder.finalize())]));
