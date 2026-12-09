import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { estimateLag } from '../src/lib/alignment/xcorr.ts';
import { resample } from '../src/lib/dsp/resample.ts';

function readPcm(path: string): Float32Array {
  const bytes = readFileSync(path);
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
}

for await (const line of createInterface({ input: process.stdin })) {
  const { ref, candidate, refRate, candRate } = JSON.parse(line);
  let b = readPcm(candidate);
  if (refRate !== candRate) b = resample(b, candRate, refRate, { quality: 'high' });
  const result = estimateLag(readPcm(ref), b, refRate, { maxLagSamples: Math.round(refRate / 2) });
  console.log(JSON.stringify({
    status: result.status, confidence: result.confidence,
    lagSeconds: result.fineLag / refRate, reasons: result.reasonCodes,
  }));
}
