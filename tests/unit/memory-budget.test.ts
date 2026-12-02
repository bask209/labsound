import { afterEach, describe, expect, it, vi } from 'vitest';
import { admit, deviceBudget, estimateDecodeBytes, estimateStftBytes } from '../../src/lib/memory/budget';

describe('analysis memory estimates', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('counts Float32 and Int32 PCM, source copies, integer hash workspace and derivatives', () => {
    expect(estimateDecodeBytes({
      durationSeconds: 2, sampleRate: 48000, channels: 2, codec: 'pcm_int', bitsPerSample: 24,
      byteLength: 576044, workspaceBytes: 100,
    })).toBe(3840188);
    expect(estimateDecodeBytes({
      durationSeconds: 1, sampleRate: 48000, channels: 1, codec: 'pcm_float',
    })).toBe(192000);
  });

  it('uses the decimated PCM rate and accounts for packed source and DSD workspace', () => {
    expect(estimateDecodeBytes({
      durationSeconds: 1, sampleRate: 2822400, channels: 2, codec: 'dsd', bitsPerSample: 1,
    })).toBe(19952416);
  });

  it('counts centred and full-only STFT frames and FFT workspace', () => {
    // 64 input samples, 9 bins, 44 bytes per frame, and 1024 bytes of FFT scratch.
    const geometry = { fftSize: 16, hopSize: 8 };
    expect(estimateStftBytes(64, { ...geometry, center: true })).toBe(1932);
    expect(estimateStftBytes(64, { ...geometry, center: false })).toBe(1844);
    expect(estimateStftBytes(8, { ...geometry, center: false })).toBe(1088);
  });

  it('uses the reported memory fraction, with a ceiling and conservative default', () => {
    vi.stubGlobal('navigator', { deviceMemory: 0.5 });
    expect(deviceBudget()).toEqual({ bytes: 67108864, source: 'reported' });
    vi.stubGlobal('navigator', { deviceMemory: 8 });
    expect(deviceBudget()).toEqual({ bytes: 536870912, source: 'reported' });
    vi.stubGlobal('navigator', {});
    expect(deviceBudget()).toEqual({ bytes: 268435456, source: 'default' });
  });

  it('reports oversized and unestimable work before allocation', () => {
    const budget = { bytes: 1024, source: 'default' } as const;
    expect(admit(1024, budget)).toEqual({ status: 'ok', reason: 'within-budget' });
    expect(admit(1025, budget)).toEqual({ status: 'needs-excerpt', reason: 'device-budget' });
    expect(admit(estimateDecodeBytes({ durationSeconds: NaN, sampleRate: 48000, channels: 2 }), budget))
      .toEqual({ status: 'needs-excerpt', reason: 'unknown-size' });
    expect(admit(estimateStftBytes(Number.MAX_SAFE_INTEGER, { fftSize: 16, hopSize: 1, center: true }), budget))
      .toEqual({ status: 'needs-excerpt', reason: 'unknown-size' });
  });
});
