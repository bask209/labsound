import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decodeFile } from '../../src/lib/audio/decode';
import { runAnalysis } from '../../src/lib/worker-client/operations';
import manifest from '../../fixtures/media/native-lossless/manifest.json';

const fixture = (name: string) => new Uint8Array(readFileSync(new URL(
  `../../fixtures/media/native-lossless/${name}`, import.meta.url,
)));

describe('native lossless decode against FFmpeg PCM', () => {
  for (const [name, reference] of Object.entries(manifest)) {
    it(name, async () => {
      const bytes = fixture(name);
      const result = await runAnalysis({ op: 'decode', payload: { bytes, workspaceBytes: 0 } },
        new AbortController().signal, () => undefined, true);
      expect(result).toMatchObject({
        sampleRate: reference.rate, channels: reference.channels, frames: reference.frames,
        bitsPerSample: reference.bits,
        descriptor: { codec: reference.codec, valid: true, pcmSha256: reference.sha256, decoder: { path: 'ts-native' } },
      });
      const view = new DataView(bytes.buffer);
      const truncated = reference.codec === 'wavpack' ? view.getUint32(4, true) + 7 : bytes.length - 1;
      await expect(decodeFile(bytes.subarray(0, truncated))).rejects.toMatchObject({ code: 'E_TRUNCATED' });
    });
  }

  it.each([0x8, 0x80, 0x80000000])('refuses unsupported WavPack flags %i', async (flag) => {
    const bytes = fixture('wavpack-16-1ch-44100.wv');
    const header = new DataView(bytes.buffer);
    header.setUint32(24, header.getUint32(24, true) | flag, true);
    await expect(decodeFile(bytes)).rejects.toMatchObject({ code: 'E_UNSUPPORTED_CODEC', params: { codec: 'WavPack' } });
  });

  it('rejects a changed WavPack audio CRC', async () => {
    const bytes = fixture('wavpack-16-1ch-44100.wv');
    bytes[28] ^= 1;
    await expect(decodeFile(bytes)).rejects.toMatchObject({ code: 'E_DECODE_FAILED' });
  });

  it.each(['alac-24-2ch-96000.m4a', 'wavpack-packed-24-2ch-96000.wv'])('respects the existing worker budget for %s', async (name) => {
    await expect(runAnalysis({ op: 'decode', payload: { bytes: fixture(name), workspaceBytes: 512 * 1024 * 1024 } },
      new AbortController().signal, () => undefined, true)).rejects.toMatchObject({ code: 'E_TOO_LARGE' });
  });
});
