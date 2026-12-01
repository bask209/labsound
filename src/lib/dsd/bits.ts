/** A channel's logical bit positions, in time order. Samples are bytes with value 0 or 1. */
export interface DsdBitSource {
  readonly length: number;
  readBits(startBit: number, count: number): Uint8Array;
}

export type DsdBits = Uint8Array | DsdBitSource;

export const MAX_BIT_WINDOW = 2 ** 20;

export function checkRange(length: number, start: number, count: number): void {
  if (!Number.isSafeInteger(length) || length < 0 || !Number.isSafeInteger(start) || start < 0 ||
    !Number.isSafeInteger(count) || count < 0 || count > length - start) {
    throw new RangeError('DSD sample range is outside the source');
  }
}

export function readBits(bits: DsdBits, start: number, count: number): Uint8Array {
  const result = bits instanceof Uint8Array ? bits.subarray(start, start + count) : bits.readBits(start, count);
  if (result.length !== count) throw new RangeError('DSD source returned the wrong number of bits');
  return result;
}

export function asBipolar(bit: number): number {
  if (bit > 1) throw new RangeError('DSD samples must be 0 or 1');
  return 2 * bit - 1;
}
