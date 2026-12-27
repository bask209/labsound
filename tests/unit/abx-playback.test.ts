import { describe, expect, it } from 'vitest';
import { compare } from '../../src/lib/compare/pipeline';
import { renderPlaybackPair, stereoChannelsSwapped } from '../../src/components/abx/abx-material';
import { LabSoundError, type GainDecision } from '../../src/contracts';
import { resample } from '../../src/lib/dsp/resample';
import { MATCH_TOLERANCE_LU, measureLoudness } from '../../src/lib/loudness/bs1770';
import { AnalysisClient } from '../../src/lib/worker-client';
import { mulberry32 } from '../../src/lib/dsp/quantize';

// The code that runs in the worker, on this thread.
const client = new AnalysisClient({ workerFactory: () => { throw new Error('no worker'); } });

/** The previous synchronous check, kept verbatim as the reference for the worker version. */
function verifyPlaybackGain({ sampleRate, ref, cand, gain }: Pick<ReturnType<typeof compare>, 'sampleRate' | 'ref' | 'cand' | 'gain'>, playbackRate: number): GainDecision {
  if (sampleRate === playbackRate) return gain;
  const measure = (channels: Float32Array[], gainDb: number) => {
    const linear = 10 ** (gainDb / 20);
    return measureLoudness(channels.map((channel) => {
      const output = resample(channel, sampleRate, playbackRate);
      for (let i = 0; i < output.length; i++) output[i] *= linear;
      return output;
    }), playbackRate);
  };
  const reference = measure(ref, gain.gainsDb.ref ?? 0);
  const candidate = measure(cand, gain.gainsDb.cand ?? 0);
  if (reference.integratedLufs === null || candidate.integratedLufs === null) throw new LabSoundError('E_LOUDNESS_UNDEFINED');
  const residualMismatchLu = Math.abs(reference.integratedLufs - candidate.integratedLufs);
  if (!(residualMismatchLu <= MATCH_TOLERANCE_LU)) throw new LabSoundError('E_LEVEL_MISMATCH');
  const peak = Math.max(reference.truePeakDbtp, candidate.truePeakDbtp);
  if (!(peak <= -1)) throw new LabSoundError('E_ABX_PLAYBACK_PEAK');
  return { ...gain, residualMismatchLu, headroomDbtp: -peak };
}

describe('formal ABX playback levels', () => {
  it('decides exactly the same gain in batches as in one pass, and keeps the samples the engine would make', async () => {
    const sampleRate = 44_100, random = mulberry32(7);
    // Longer than one resampling batch (32,768 output samples), stereo, with a level offset to match.
    const left = Float32Array.from({ length: 2.5 * sampleRate }, () => (random() - 0.5) * 0.3);
    const right = left.map((v) => v * 0.5 + (random() - 0.5) * 0.1);
    const audio = (float: Float32Array[]) => ({ sourceId: 's', sampleRate, channels: 2, frames: left.length, float, bitsPerSample: null });
    const comparison = compare(audio([left, right]), audio([left, right].map((c) => c.map((v) => v * 0.7 + (random() - 0.5) * 1e-3))));
    const progress: number[] = [];
    const pair = await renderPlaybackPair(client, comparison, 48_000, { onProgress: (f) => progress.push(f) });
    expect(pair.gain).toEqual(verifyPlaybackGain(comparison, 48_000)); // exact, no tolerance
    expect(pair.sampleRate).toBe(48_000);
    expect(pair.ref).toEqual(comparison.ref.map((c) => resample(c, sampleRate, 48_000)));
    expect(pair.cand).toEqual(comparison.cand.map((c) => resample(c, sampleRate, 48_000)));
    expect(progress.length).toBeGreaterThan(4);
    expect(progress).toEqual([...progress].sort((a, b) => a - b));
  });

  it('stops between batches when it is cancelled', async () => {
    const quiet = [new Float32Array(44_100 * 4).fill(0.01)];
    const gain = { gainsDb: {} } as GainDecision;
    const request = new AbortController();
    await expect(renderPlaybackPair(client, { sampleRate: 44_100, ref: quiet, cand: quiet, gain }, 48_000, {
      signal: request.signal, onProgress: (f) => { if (f > 0) request.abort(); },
    })).rejects.toMatchObject({ code: 'E_CANCELLED' });
  });

  it('refuses a decoded match that loses its level match at the output rate', async () => {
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
    await expect(renderPlaybackPair(client, comparison, 48_000)).rejects.toThrow('E_LEVEL_MISMATCH');
  });

  it('keeps a 6.02 dB compensated match through resampling', async () => {
    const sampleRate = 96_000;
    const random = mulberry32(43);
    const ref = Float32Array.from({ length: sampleRate }, () => (random() - 0.5) * 0.2);
    const audio = (channel: Float32Array) => ({
      sourceId: 's', sampleRate, channels: 1, frames: channel.length, float: [channel], bitsPerSample: null,
    });
    const comparison = compare(audio(ref), audio(ref.map(sample => sample / 2)));
    const { gain } = await renderPlaybackPair(client, comparison, 48_000);
    expect(gain.gainsDb.cand).toBeCloseTo(20 * Math.log10(2), 6);
    expect(gain.residualMismatchLu).toBeCloseTo(0, 6);
  });
});

describe('formal ABX channel order', () => {
  it('detects a stereo exchange despite an unchanged alignment mid signal', () => {
    const random = mulberry32(11);
    const mid = Float32Array.from({ length: 24_000 }, () => (random() - 0.5) * 0.04);
    const side = mid.map(() => (random() - 0.5) * 0.12);
    const left = mid.map((m, i) => m + side[i]);
    const right = mid.map((m, i) => m - side[i]);
    const audio = (float: Float32Array[]) => ({
      sourceId: 's', sampleRate: 48_000, channels: float.length, frames: mid.length, float, bitsPerSample: null,
    });
    const comparison = compare(audio([left, right]), audio([right, left]));
    expect(comparison.alignment.peakCorrelation).toBeCloseTo(1, 6);
    expect(stereoChannelsSwapped(comparison.ref, comparison.cand)).toBe(true);
    expect(stereoChannelsSwapped([left, right], [left, right])).toBe(false);
    expect(stereoChannelsSwapped([left, left], [left, left])).toBe(false);
    expect(stereoChannelsSwapped([left], [left])).toBe(false);
  });
});
