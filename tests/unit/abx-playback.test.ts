import { describe, expect, it } from 'vitest';
import { compare } from '../../src/lib/compare/pipeline';
import { verifyPlaybackGain } from '../../src/components/abx/abx-material';
import { mulberry32 } from '../../src/lib/dsp/quantize';

describe('formal ABX playback levels', () => {
  it('refuses a decoded match that loses its level match at the output rate', () => {
    const sampleRate = 96_000;
    const random = mulberry32(43);
    const ref = Float32Array.from({ length: sampleRate }, () => (random() - 0.5) * 0.2);
    // 36 kHz is above the 48 kHz playback Nyquist frequency.
    const cand = ref.map((sample, i) => sample + 0.055 * Math.sin(2 * Math.PI * 36_000 * i / sampleRate));
    const audio = (channel: Float32Array) => ({
      sourceId: 's', sampleRate, channels: 1, frames: channel.length, float: [channel], bitsPerSample: null,
    });
    const comparison = compare(audio(ref), audio(cand));
    expect(comparison.eligible).toBe(true);
    expect(comparison.gain.status).toBe('matched');
    expect(() => verifyPlaybackGain(comparison, 48_000)).toThrow('E_LEVEL_MISMATCH');
  });

  it('keeps a 6.02 dB compensated match through resampling', () => {
    const sampleRate = 96_000;
    const random = mulberry32(43);
    const ref = Float32Array.from({ length: sampleRate }, () => (random() - 0.5) * 0.2);
    const audio = (channel: Float32Array) => ({
      sourceId: 's', sampleRate, channels: 1, frames: channel.length, float: [channel], bitsPerSample: null,
    });
    const comparison = compare(audio(ref), audio(ref.map(sample => sample / 2)));
    const gain = verifyPlaybackGain(comparison, 48_000);
    expect(gain.gainsDb.cand).toBeCloseTo(20 * Math.log10(2), 6);
    expect(gain.residualMismatchLu).toBeCloseTo(0, 6);
  });
});
