import { describe, expect, it } from 'vitest';
import { applyCompressor } from '../../src/lib/mastering/index.ts';

describe('linked stereo compressor', () => {
  it.each([
    [-36, -33],
    [-27, -24.28125],
    [-24, -22.125],
    [-21, -20.53125],
    [-18, -19.5],
    [-12, -18],
  ])('maps a steady %s dBFS RMS sine to %s dBFS RMS', (inputDb, expectedDb) => {
    const sampleRate = 48_000;
    // At 1 kHz the 10 ms RMS window contains exactly ten cycles.
    const amplitude = Math.SQRT2 * 10 ** (inputDb / 20);
    const right = Float32Array.from({ length: 2400 }, (_, i) =>
      amplitude * Math.sin(2 * Math.PI * i / 48));
    const left = right.map(sample => sample / 4);
    const output = applyCompressor({ sampleRate, channels: [left, right] }, {
      detector: 'rms', thresholdDb: -24, ratio: 4, kneeDb: 12,
      attackMs: 0, releaseMs: 0, makeupDb: 3,
    });
    const [quiet, loud] = output.channels;
    const steady = loud.subarray(480);
    const energy = steady.reduce((sum, sample) => sum + sample ** 2, 0) / steady.length;
    // Closed-form soft knee: -0.75 * (level + 30)^2 / 24 between -30 and -18.
    expect(Math.abs(10 * Math.log10(energy) - expectedDb)).toBeLessThan(2e-5);
    expect(quiet.every((sample, i) => sample === loud[i] / 4)).toBe(true);
  });

  it.each([23, 28])('retains the RMS level of a 2^-%i tail after a loud passage', exponent => {
    const sampleRate = 48_000;
    const windowFrames = 480;
    const tail = 2 ** -exponent;
    const left = new Float32Array(windowFrames + 12_000).fill(tail);
    left.fill(1, 0, windowFrames);
    const output = applyCompressor({ sampleRate, channels: [left, new Float32Array(left.length)] }, {
      detector: 'rms', thresholdDb: 20 * Math.log10(tail) - 12, ratio: 4, kneeDb: 0,
      attackMs: 0, releaseMs: 0, makeupDb: 0, rmsWindowMs: 10,
    });
    // A full tail window has RMS = tail and sits 12 dB above the threshold.
    const expectedGainDb = 12 / 4 - 12;
    for (const frame of [2 * windowFrames - 1, left.length - 1]) {
      const gainDb = 20 * Math.log10(output.channels[0][frame] / tail);
      expect(Math.abs(gainDb - expectedGainDb)).toBeLessThan(1e-5);
    }
  });

  it('maps the peak of a steady sine through a hard knee with makeup', () => {
    // A sine at fs/4 with phase pi/4 has constant absolute sample magnitude.
    const sampleRate = 32_000;
    const pattern = [0.5, 0.5, -0.5, -0.5];
    const right = Float32Array.from({ length: 1024 }, (_, i) => pattern[i % 4]);
    const output = applyCompressor({ sampleRate, channels: [right, right] }, {
      detector: 'peak', ratio: 2, thresholdDb: 20 * Math.log10(0.125),
      kneeDb: 0, attackMs: 0, releaseMs: 0, makeupDb: 20 * Math.log10(2),
    });
    // A 4× over-threshold input becomes 2× over threshold, then makeup doubles it.
    expect(output.channels[0]).toEqual(right);
  });

  it.each([0, 1] as const)('rejects makeup gain outside the Float32 sample range in channel %i', channel => {
    const channels = [new Float32Array(64), new Float32Array(64)] as const;
    channels[channel].fill(channel === 0 ? 2 ** 127 : -(2 ** 127));
    // Unity ratio leaves only the +12 dB boost, which exceeds 2×.
    expect(() => applyCompressor({ sampleRate: 48_000, channels }, {
      detector: 'peak', thresholdDb: 0, ratio: 1, kneeDb: 0,
      attackMs: 0, releaseMs: 0, makeupDb: 12,
    })).toThrowError(new RangeError('Gain exceeds the Float32 sample range'));
  });

  it.each([8_000, 48_000])('reaches the 63.2 percent attack and release points at %s Hz', sampleRate => {
    const attackFrames = sampleRate / 100;
    const releaseFrames = sampleRate / 50;
    const startAttack = 20;
    const startRelease = startAttack + 20 * attackFrames;
    const right = new Float32Array(startRelease + releaseFrames).fill(0.0625);
    right.fill(0.5, startAttack, startRelease);
    const output = applyCompressor({
      sampleRate, channels: [right.map(sample => sample / 2), right],
    }, {
      detector: 'peak', ratio: 2, thresholdDb: 20 * Math.log10(0.125),
      kneeDb: 0, attackMs: 10, releaseMs: 20, makeupDb: 0,
    });
    const gainDbAt = (index: number) => 20 * Math.log10(output.channels[1][index] / right[index]);
    const steadyReduction = 20 * Math.log10(0.5);
    expect(Math.abs(gainDbAt(startAttack + attackFrames - 1)
      - steadyReduction * (1 - Math.exp(-1)))).toBeLessThan(1e-5);
    expect(Math.abs(gainDbAt(startRelease + releaseFrames - 1)
      - steadyReduction * Math.exp(-1))).toBeLessThan(1e-5);
  });
});
