import { describe, expect, it } from 'vitest';
import { master, type MasteringStage } from '../../src/lib/mastering/index.ts';

describe('offline mastering chain', () => {
  it('bypasses every disabled stage with a bit-identical stereo result and no processing record', () => {
    const leftBits = [0x80000000, 1, 0x3f7fffff, 0xbf800001];
    const rightBits = [0, 0x80000001, 0x3f800000, 0x3f800001];
    const left = new Float32Array(Uint32Array.from(leftBits).buffer);
    const right = new Float32Array(Uint32Array.from(rightBits).buffer);
    const source = { sampleRate: 44_100, channels: [left, right] as const };
    const disabled = [
      { kind: 'gain', options: { gainDb: 18 }, bypass: true },
      { kind: 'limiter', options: { ceilingDbtp: -12 }, bypass: true },
    ] as const;

    for (const chain of [[], disabled]) {
      const { audio, records, gainStaging } = master(chain, source);
      expect(audio).toBe(source);
      expect([...new Uint32Array(audio.channels[0].buffer)]).toEqual(leftBits);
      expect([...new Uint32Array(audio.channels[1].buffer)]).toEqual(rightBits);
      expect(records).toEqual([]);
      expect(gainStaging.output).toEqual(gainStaging.input);
      expect(gainStaging.input).toMatchObject({
        integratedLufs: null, loudnessRangeLu: null, plrDb: null, clippedSampleCount: 2,
      });
    }
  });

  it('runs stages in order and records the applied experimental settings', () => {
    const left = Float32Array.of(0.125, -0.375, 0.5, 0.75);
    const right = Float32Array.of(0, 0.125, -0.75, 0);
    const gainDb = 20 * Math.log10(2);
    const source = { sampleRate: 48_000, channels: [left, right] as const };
    const chain: MasteringStage[] = [
      { kind: 'gain', options: { gainDb } },
      { kind: 'eq', options: { type: 'peaking', frequencyHz: 4000, gainDb: 0 } },
      { kind: 'compressor', options: {
        detector: 'rms', thresholdDb: -20, ratio: 1, kneeDb: 4, attackMs: 10, releaseMs: 20, makeupDb: 0,
      } },
      { kind: 'limiter', options: { ceilingDbtp: 0 }, bypass: true },
      { kind: 'clipper', options: { type: 'hard', thresholdDbfs: 0 } },
    ];
    const result = master(chain, source);
    expect(result.audio.sampleRate).toBe(source.sampleRate);
    expect(result.audio.channels[0]).toEqual(Float32Array.of(0.25, -0.75, 1, 1));
    expect(result.audio.channels[1]).toEqual(Float32Array.of(0, 0.25, -1, 0));
    expect(result.records.map(record => [record.kind, record.method, record.mode, record.appliedTo])).toEqual([
      ['gain', 'labsound.mastering.gain@1', 'experimental', 'both'],
      ['effect', 'labsound.mastering.eq@1', 'experimental', 'both'],
      ['effect', 'labsound.mastering.compressor@1', 'experimental', 'both'],
      ['effect', 'labsound.mastering.clipper@1', 'experimental', 'both'],
    ]);
    expect(result.records[1].params).toEqual({ type: 'peaking', frequencyHz: 4000, gainDb: 0, q: 1 });
    expect(result.records[2].params.rmsWindowMs).toBe(10);
    expect(result.records[3].params.affectedSampleCount).toBe(2);
    expect(result.gainStaging.output.clippedSampleCount).toBe(0);
    expect(left[3]).toBe(0.75);
    expect(right[2]).toBe(-0.75);

    const gainOnly = master([chain[0]], source);
    expect(gainOnly.audio.channels[0][3]).toBe(1.5);
    expect(gainOnly.gainStaging.output.clippedSampleCount).toBe(2);
  });

  it('reports input and output loudness, LRA, PLR, true peak and crest factor', () => {
    const sampleRate = 48_000;
    const tone = Float32Array.from({ length: sampleRate * 3.2 }, (_, i) =>
      0.125 * Math.sin(2 * Math.PI * i / 48));
    const gainDb = 20 * Math.log10(2);
    const { gainStaging } = master([{ kind: 'gain', options: { gainDb } }], {
      sampleRate, channels: [tone, tone],
    });
    const referencePeakDb = 20 * Math.log10(0.125);
    // The reference 48 kHz BS.1770 biquads give +0.6977044 dB at 1 kHz.
    // The two equal channels sum +3.0103 dB of energy, offsetting sine RMS.
    const referenceLufs = referencePeakDb + 0.6977044 - 0.691;
    for (const [report, appliedGain] of [[gainStaging.input, 0], [gainStaging.output, gainDb]] as const) {
      expect(report.integratedLufs).not.toBeNull();
      expect(Math.abs(report.integratedLufs! - referenceLufs - appliedGain)).toBeLessThan(0.001);
      expect(report.loudnessRangeLu).not.toBeNull();
      expect(report.loudnessRangeLu).toBeCloseTo(0, 3);
      expect(Math.abs(report.truePeakDbtp - referencePeakDb - appliedGain)).toBeLessThan(0.01);
      expect(report.plrDb).not.toBeNull();
      expect(Math.abs(report.plrDb! - (referencePeakDb - referenceLufs))).toBeLessThan(0.01);
      expect(report.crestFactorDb).toBeCloseTo(10 * Math.log10(2), 5);
      expect(report.clippedSampleCount).toBe(0);
    }
  });

  it('records limiter timing and correction with empty input', () => {
    const source = { sampleRate: 96_000, channels: [new Float32Array(), new Float32Array()] as const };
    const result = master([{ kind: 'limiter', options: { ceilingDbtp: -2 } }], source);
    expect(result.audio).toBe(source);
    expect(result.records[0]).toMatchObject({
      method: 'labsound.mastering.limiter@1',
      mode: 'experimental',
      params: { ceilingDbtp: -2, lookAheadMs: 5, releaseMs: 50, lookAheadFrames: 0, postAttenuationDb: 0 },
    });
  });
});
