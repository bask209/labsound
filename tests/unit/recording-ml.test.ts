import { describe, expect, it } from 'vitest';
import type { DecodedAudio } from '../../src/contracts';
import matching from '../../public/models/matching-v2.json';
import provenance from '../../public/models/provenance-v2.json';
import matchingParity from '../../ml/parity-matching-v2.json';
import provenanceParity from '../../ml/parity-provenance-v2.json';
import { alignRecording } from '../../src/lib/alignment/recording';
import { predictProbability, type BinaryModel } from '../../src/lib/ml/evaluator';
import { assessRecordingConfidence } from '../../src/lib/ml/recording-confidence';
import { provenanceBatches, provenanceExcerpts } from '../../src/lib/provenance/recording';

const rate = 48000;

function audio(float: Float32Array, sourceId = 'reference'): DecodedAudio {
  return { float: [float], sampleRate: rate, sourceId, frames: float.length, channels: 1, bitsPerSample: null };
}

function signal(seconds: number) {
  let state = 7654;
  let filtered = 0;
  return Float32Array.from({ length: rate * seconds }, (_, i) => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const time = i / rate;
    filtered = .8 * filtered + .2 * (state / 2 ** 31 - 1);
    return .3 * filtered + .1 * Math.sin(2 * Math.PI * (60 * time + 30 * time ** 2));
  });
}

describe('recording alignment', () => {
  it('finds a delayed copy beyond the old search bound and supports the same gain-independent offset across segments', () => {
    const reference = signal(8);
    const offset = 5 * rate + 177;
    const candidate = new Float32Array(reference.length + offset);
    candidate.set(reference.map(value => .65 * value), offset);
    const match = alignRecording(audio(reference), audio(candidate, 'candidate'));
    expect(match.condition).toBe('stable');
    expect(Math.abs(match.alignment.fineLag - offset)).toBeLessThan(.25);
    expect(match.segments.filter(segment => segment.agrees).length).toBeGreaterThan(1);
    expect(match.differentMaster).toBe(true);
    expect(assessRecordingConfidence(match).alignment).toBe(match.alignment);
  });

  it('does not call a recording stable when its last seconds were edited (Astra 6.3 audit N1)', () => {
    const ref = signal(8);
    const cand = new Float32Array(ref.length);
    cand.set(ref.subarray(0, 6 * rate));
    cand.set(ref.subarray(6 * rate - 480, ref.length - 480), 6 * rate); // final two seconds delayed by 10 ms
    const result = alignRecording(audio(ref), audio(cand, 'candidate'));
    expect(result.condition).not.toBe('stable');
    expect(result.agreement).toBeLessThan(1);
    expect(result.alignment.status).toBe('uncertain');
  });

  it('abstains when the same excerpt can align at several offsets', () => {
    const reference = signal(4);
    const candidate = new Float32Array(reference.length * 3);
    for (let i = 0; i < 3; i++) candidate.set(reference, i * reference.length);
    const match = assessRecordingConfidence(alignRecording(audio(reference), audio(candidate, 'candidate')));
    expect(match.condition).toBe('ambiguous');
    expect(match.alignment.status).toBe('uncertain');
    expect(match.advisoryAbstains).toBe(true);
    expect(match.candidates.length).toBeGreaterThanOrEqual(2);
    for (const { lagSeconds } of match.candidates) {
      expect([0, 4, 8].some(expected => Math.abs(lagSeconds - expected) < 1 / rate)).toBe(true);
    }
  });
});

describe('recording provenance', () => {
  it('measures coverage through the end of the file and abstains on silence', () => {
    const pcm = new Float32Array(33 * rate);
    const excerpts = provenanceExcerpts({ ...audio(pcm), bitsPerSample: 24, int: [new Int32Array(pcm.length)] });
    const batches = provenanceBatches(excerpts);
    let next = batches.next();
    while (!next.done) next = batches.next();
    expect(next.value.status).toBe('inconclusive');
    expect(next.value.intervals.map(interval => interval.startSeconds)).toEqual([0, 29 / 6, 29 / 3, 14.5, 58 / 3, 145 / 6, 29]);
    expect(next.value.intervals.at(-1)?.endSeconds).toBe(33);
    expect(next.value.intervals.every(interval => interval.score === null && interval.reason === 'insufficient-signal')).toBe(true);
  });
});

describe('frozen Python and browser inference parity', () => {
  for (const [name, model, fixtures] of [
    ['alignment confidence', matching.predictor, matchingParity],
    ['provenance evidence', provenance.predictor, provenanceParity],
  ] as const) {
    it(`reproduces sklearn scores for ${name}`, () => {
      for (const { features, score } of fixtures) {
        expect(predictProbability(model as BinaryModel, features)).toBeCloseTo(score, 12);
      }
    });
  }
});
