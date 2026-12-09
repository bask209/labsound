import type { DecodedAudio } from '../../contracts/index.ts';
import weights from '../../../public/models/provenance-v2.json';
import { predictProbability, type BinaryModel } from '../ml/evaluator.ts';
import { extractProvenanceFeatures, type ProvenanceEvidence } from './features.ts';
import { provenanceStarts } from './intervals.ts';
import type { ProvenanceAssessment } from './index.ts';

export const PROVENANCE_RECORDING_METHOD = 'labsound.provenance@2';
interface RecordingModel {
  method: typeof PROVENANCE_RECORDING_METHOD;
  predictor: BinaryModel;
  bounds: number[][];
  thresholds: { low: number; high: number };
  minimumCoverage: number;
}

const model = weights as RecordingModel;
type Status = ProvenanceAssessment['status'];
type Reason = ProvenanceAssessment['reason'];

export interface ProvenanceInterval {
  startSeconds: number;
  endSeconds: number;
  score: number | null;
  status: Status;
  reason: Reason;
  cutoffHz: number | null;
}

export interface RecordingProvenance {
  method: typeof PROVENANCE_RECORDING_METHOD;
  status: Status;
  reason: Reason | 'mixed-intervals';
  intervals: ProvenanceInterval[];
  evidence: ProvenanceEvidence | null;
  evidenceInterval: number | null;
}

export interface ProvenanceExcerpt {
  start: number;
  audio: DecodedAudio;
}

export function provenanceExcerpts(audio: DecodedAudio): ProvenanceExcerpt[] {
  return provenanceStarts(audio.frames, audio.sampleRate).map(start => {
    const frames = 4 * audio.sampleRate;
    return { start, audio: {
      ...audio, frames,
      float: audio.float.map(channel => channel.subarray(start, start + frames)),
      int: audio.int?.map(channel => channel.subarray(start, start + frames)),
    } };
  });
}

export function scoreInterval(excerpt: ProvenanceExcerpt): { interval: ProvenanceInterval; evidence: ProvenanceEvidence | null } {
  const { start, audio } = excerpt;
  const measured = extractProvenanceFeatures(audio);
  let status: Status = 'inconclusive';
  let reason: Reason = 'unsupported-input';
  let score = null;
  if (measured) {
    reason = 'insufficient-signal';
    if (measured.sufficientSignal) {
      const outside = measured.features.filter((value, i) => value < model.bounds[i][0] || value > model.bounds[i][1]).length;
      reason = 'out-of-distribution';
      if (outside <= 2) {
        score = predictProbability(model.predictor, measured.features);
        if (score >= model.thresholds.high) status = 'consistent-with-lossy';
        else if (score <= model.thresholds.low) status = 'no-evidence';
        reason = status === 'inconclusive' ? 'uncertain-score' : 'model-evidence';
      }
    }
  }
  return {
    interval: {
      startSeconds: start / audio.sampleRate, endSeconds: (start + audio.frames) / audio.sampleRate,
      score, status, reason, cutoffHz: measured?.evidence.cutoff?.estimateHz ?? null,
    },
    evidence: measured?.evidence ?? null,
  };
}

export function* provenanceBatches(excerpts: ProvenanceExcerpt[]): Generator<void, RecordingProvenance> {
  const intervals: ProvenanceInterval[] = [];
  let evidence: ProvenanceEvidence | null = null;
  let evidenceInterval: number | null = null;
  for (const excerpt of excerpts) {
    const measured = scoreInterval(excerpt);
    if (measured.evidence && (evidenceInterval === null ||
        (intervals[evidenceInterval].score === null && measured.interval.score !== null))) {
      evidence = measured.evidence;
      evidenceInterval = intervals.length;
    }
    intervals.push(measured.interval);
    yield;
  }
  const positive = intervals.filter(interval => interval.status === 'consistent-with-lossy').length;
  const negative = intervals.filter(interval => interval.status === 'no-evidence').length;
  const required = Math.max(Math.min(2, intervals.length), Math.ceil(model.minimumCoverage * intervals.length));
  let status: Status = 'inconclusive';
  let reason: RecordingProvenance['reason'] = 'unsupported-input';
  if (intervals.length) {
    reason = intervals.find(interval => interval.score !== null) ? 'uncertain-score' :
      intervals.find(interval => interval.reason === 'out-of-distribution')?.reason ?? intervals[0].reason;
    if (positive && negative) reason = 'mixed-intervals';
    else if (positive >= required) status = 'consistent-with-lossy';
    else if (negative >= required) status = 'no-evidence';
  }
  if (status !== 'inconclusive') reason = 'model-evidence';
  return { method: PROVENANCE_RECORDING_METHOD, status, reason, intervals, evidence, evidenceInterval };
}
