import type { DecodedAudio } from '../../contracts/index.ts';
import bundledWeights from '../../../public/models/provenance-v1.json';
import { predictProbability, type BinaryModel } from '../ml/evaluator.ts';
import { extractProvenanceFeatures, type ProvenanceEvidence } from './features.ts';

interface ProvenanceModel {
  schema: 1;
  predictor: BinaryModel;
  thresholds: { low: number; high: number };
  bounds: number[][];
  release: { consistentWithLossy: boolean; noEvidence: boolean; probability: boolean };
}

export const PROVENANCE_METHOD = 'labsound.provenance@1';
export const provenanceModel = bundledWeights as ProvenanceModel;

export interface ProvenanceAssessment {
  method: typeof PROVENANCE_METHOD;
  status: 'consistent-with-lossy' | 'no-evidence' | 'inconclusive';
  priorLossyProbability: number | null;
  reason: 'unsupported-input' | 'insufficient-signal' | 'out-of-distribution' | 'uncertain-score' | 'model-evidence';
  evidence: ProvenanceEvidence | null;
}

/** Assess evidence in a losslessly decoded, native-rate integer PCM excerpt. */
export function analyzeProvenance(audio: DecodedAudio): ProvenanceAssessment {
  const measured = extractProvenanceFeatures(audio);
  const inconclusive = (reason: ProvenanceAssessment['reason']): ProvenanceAssessment => ({
    method: PROVENANCE_METHOD, status: 'inconclusive', priorLossyProbability: null,
    reason, evidence: measured?.evidence ?? null,
  });
  if (!measured) return inconclusive('unsupported-input');
  if (!measured.sufficientSignal) return inconclusive('insufficient-signal');
  const { predictor, thresholds, bounds, release } = provenanceModel;
  const outside = measured.features.filter((value, i) => value < bounds[i][0] || value > bounds[i][1]).length;
  if (outside > 2) return inconclusive('out-of-distribution');
  const probability = predictProbability(predictor, measured.features);
  let status: ProvenanceAssessment['status'];
  if (probability >= thresholds.high && release.consistentWithLossy) {
    status = 'consistent-with-lossy';
  } else if (probability <= thresholds.low && release.noEvidence) {
    status = 'no-evidence';
  } else {
    return inconclusive('uncertain-score');
  }
  return {
    method: PROVENANCE_METHOD, status, reason: 'model-evidence',
    priorLossyProbability: release.probability ? probability : null,
    evidence: measured.evidence,
  };
}
