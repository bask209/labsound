import { describe, expect, it } from 'vitest';
import { applyClipper } from '../../src/lib/mastering/clipper.ts';

describe('mastering clipper', () => {
  it('clips only samples exceeding the hard threshold and counts each channel', () => {
    const left = Float32Array.of(-1.25, -0.5, -0, 0.25, 0.5, 0.75);
    const right = Float32Array.of(1, -0.75, 0, -0.25, -0.5, 0.5);
    const result = applyClipper({ sampleRate: 44_100, channels: [left, right] }, {
      type: 'hard', thresholdDbfs: 20 * Math.log10(0.5),
    });
    expect(result.affectedSampleCount).toBe(4);
    expect(result.audio.channels[0]).toEqual(Float32Array.of(-0.5, -0.5, -0, 0.25, 0.5, 0.5));
    expect(result.audio.channels[1]).toEqual(Float32Array.of(0.5, -0.5, 0, -0.25, -0.5, 0.5));
    expect(left[0]).toBe(-1.25);
    expect(right[0]).toBe(1);
  });

  it('counts both the quadratic knee and plateau for soft clipping', () => {
    const left = Float32Array.of(-2, -1.5, -1, -0.5, 0.5, 0.75, 1.25);
    const right = Float32Array.of(0, 0, 0, 0, 0, 0, 1.5);
    const result = applyClipper({ sampleRate: 96_000, channels: [left, right] }, {
      type: 'soft', thresholdDbfs: 0,
    });
    // For T = 1, the knee has magnitude x - (x - 1/2)^2 / 2.
    expect(result.audio.channels[0]).toEqual(Float32Array.of(-1, -1, -0.875, -0.5, 0.5, 0.71875, 0.96875));
    expect(result.audio.channels[1]).toEqual(Float32Array.of(0, 0, 0, 0, 0, 0, 1));
    expect(result.affectedSampleCount).toBe(6);
  });
});
