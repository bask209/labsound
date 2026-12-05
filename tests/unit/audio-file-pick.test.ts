import { describe, expect, it, vi } from 'vitest';
import { decodeLocalFile } from '../../src/lib/audio/decode';

describe('local audio picker', () => {
  it('rejects an oversized file without starting a read', async () => {
    const file = { size: 512 * 1024 * 1024 + 1, arrayBuffer: vi.fn<() => Promise<ArrayBuffer>>() };
    await expect(decodeLocalFile(file)).rejects.toMatchObject({ code: 'E_TOO_LARGE' });
    expect(file.arrayBuffer).not.toHaveBeenCalled();
  });

  it('queues concurrent selections and releases the slot after a read failure', async () => {
    let rejectFirst!: (e: Error) => void;
    const firstRead = { promise: new Promise<ArrayBuffer>((_, bad) => { rejectFirst = bad; }), reject: (e: Error) => rejectFirst(e) };
    const first = { size: 4, arrayBuffer: vi.fn(() => firstRead.promise) };
    const next = { size: 4, arrayBuffer: vi.fn(async () => new ArrayBuffer(4)) };
    const firstResult = expect(decodeLocalFile(first)).rejects.toThrow('unreadable');
    const nextResult = expect(decodeLocalFile(next)).rejects.toMatchObject({ code: 'E_UNSUPPORTED_FORMAT' });
    await Promise.resolve();
    expect(first.arrayBuffer).toHaveBeenCalledOnce();
    expect(next.arrayBuffer).not.toHaveBeenCalled();
    firstRead.reject(new Error('unreadable'));
    await Promise.all([firstResult, nextResult]);
    expect(next.arrayBuffer).toHaveBeenCalledOnce();
  });
});
