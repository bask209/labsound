import { describe, expect, it } from 'vitest';
import { measureLoudness } from '../../src/lib/loudness/bs1770.ts';
import { limitTruePeak } from '../../src/lib/mastering/limiter.ts';

describe('look-ahead true-peak limiter', () => {
  it('limits a sine whose reconstructed peak is 3.01 dB above its sample peak', () => {
    const sampleRate = 48_000;
    const ceilingDbtp = -1;
    const frames = 8192;
    const peak = 10 ** (ceilingDbtp / 20);
    const pattern = [0.8, 0.8, -0.8, -0.8];
    const right = Float32Array.from({ length: frames }, (_, i) => {
      const fade = Math.min(1, i / 256, (frames - 1 - i) / 256);
      return fade * pattern[i % 4];
    });
    const left = right.map(sample => sample / 4);
    const { audio } = limitTruePeak({ sampleRate, channels: [left, right] }, { ceilingDbtp });
    const [quiet, loud] = audio.channels;
    // At fs/4, quadrature PCM samples determine the continuous sine amplitude.
    // 0.8 is already below the ceiling, but sqrt(2) * 0.8 exceeds it.
    expect(0.8).toBeLessThan(peak);
    expect(Math.SQRT2 * 0.8).toBeGreaterThan(peak);
    const steadyAmplitude = Math.hypot(loud[4096], loud[4097]);
    expect(Math.abs(20 * Math.log10(steadyAmplitude) - ceilingDbtp)).toBeLessThan(0.001);
    expect(quiet.every((sample, i) => sample === loud[i] / 4)).toBe(true);
    expect(measureLoudness([quiet, loud], sampleRate).truePeakDbtp).toBeLessThanOrEqual(ceilingDbtp);
  });

  it.each([48_000, 96_000])('enforces the measured ceiling on transients and near-Nyquist tones at %s Hz', sampleRate => {
    const frames = 4096;
    const left = Float32Array.from({ length: frames }, (_, i) =>
      1.9 * Math.sin(2 * Math.PI * 0.492 * i + 0.5));
    const right = Float32Array.from({ length: frames }, (_, i) =>
      2.3 * Math.sin(2 * Math.PI * 0.37 * i) * Math.cos(2 * Math.PI * i / 41));
    right[0] = 7;
    right[frames - 1] = -5;
    left[2000] = 6;
    const ceilingDbtp = -5.25;
    const { audio, postAttenuationDb } = limitTruePeak({ sampleRate, channels: [left, right] }, {
      ceilingDbtp, lookAheadMs: 0, releaseMs: 0,
    });
    expect(audio.channels[0]).toHaveLength(frames);
    expect(postAttenuationDb).toBeLessThan(0);
    expect(measureLoudness([...audio.channels], sampleRate).truePeakDbtp).toBeLessThanOrEqual(ceilingDbtp);
    expect(right[0]).toBe(7);
    expect(right[frames - 1]).toBe(-5);
  });

  it('reduces both channels ahead of a one-channel impulse without shifting it', () => {
    const sampleRate = 48_000;
    const left = new Float32Array(1600).fill(0.125);
    const right = new Float32Array(left.length);
    right[720] = 1.5;
    const { audio, lookAheadFrames } = limitTruePeak({ sampleRate, channels: [left, right] }, {
      ceilingDbtp: -1, lookAheadMs: 5, releaseMs: 3,
    });
    const [quiet, impulse] = audio.channels;
    expect(lookAheadFrames).toBe(240);
    expect(quiet[420]).toBeCloseTo(0.125, 5);
    expect(quiet[620]).toBeLessThan(0.12);
    expect(quiet[1200]).toBeGreaterThan(quiet[721]);
    expect(impulse.findIndex(sample => sample !== 0)).toBe(720);
  });
});
