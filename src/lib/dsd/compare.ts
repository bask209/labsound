import type { ParsedDsd } from './parse.ts';

const CHUNK = 2 ** 20;

/** True when both files hold the same one-bit samples, whatever their byte layout. */
export function sameBits(a: ParsedDsd, b: ParsedDsd): boolean {
  if (a.channels !== b.channels || a.sampleCount !== b.sampleCount) return false;
  for (let c = 0; c < a.channels; c++) for (let s = 0; s < a.sampleCount; s += CHUNK) {
    const count = Math.min(CHUNK, a.sampleCount - s), x = a.bitsAt(c, s, count), y = b.bitsAt(c, s, count);
    for (let i = 0; i < count; i++) if (x[i] !== y[i]) return false;
  }
  return true;
}
