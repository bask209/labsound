import { LabSoundError } from '../../contracts';

export const MAX_ENCODE_BYTES = 256 * 1024 * 1024;
const SLAB_BYTES = 64 * 1024;

export class ByteCollector {
  private readonly slabs: Uint8Array[] = [];
  length = 0;

  /** Copies data immediately, including views into reused WASM memory. */
  append(bytes: Uint8Array): void {
    if (this.length + bytes.length > MAX_ENCODE_BYTES) throw new LabSoundError('E_TOO_LARGE');
    for (let start = 0; start < bytes.length;) {
      const offset = this.length % SLAB_BYTES;
      if (offset === 0) this.slabs.push(new Uint8Array(SLAB_BYTES));
      const count = Math.min(bytes.length - start, SLAB_BYTES - offset);
      this.slabs[this.slabs.length - 1].set(bytes.subarray(start, start + count), offset);
      this.length += count;
      start += count;
    }
  }

  finish(prefix = new Uint8Array(0)): Uint8Array {
    const length = prefix.length + this.length;
    if (length > MAX_ENCODE_BYTES) throw new LabSoundError('E_TOO_LARGE');
    const result = new Uint8Array(length);
    result.set(prefix);
    let offset = prefix.length;
    for (const slab of this.slabs) {
      const count = Math.min(slab.length, result.length - offset);
      result.set(slab.subarray(0, count), offset);
      offset += count;
    }
    return result;
  }
}

export function joinBytes(parts: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  const length = parts.reduce((sum, bytes) => sum + bytes.length, 0);
  if (length > MAX_ENCODE_BYTES) throw new LabSoundError('E_TOO_LARGE');
  const result = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.length;
  }
  return result;
}
