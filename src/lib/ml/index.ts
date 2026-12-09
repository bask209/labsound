import bundledWeights from '../../../public/models/matching-v1.json';
import { predictProbability, type BinaryModel } from './evaluator.ts';
import { extractMatchingFeatures, matchingFeatureNames } from './matching-features.ts';
import type { DecodedAudio } from '../../contracts/index.ts';

interface MatchingModel {
  schema: 1;
  activeMatching: boolean;
  activeRanking: boolean;
  thresholds: { low: number; high: number; master: number };
  same: BinaryModel;
  rank: BinaryModel;
  master: BinaryModel;
}

export const matchingModel = bundledWeights as MatchingModel;
export const MATCHING_METHOD = 'labsound.match@1';

export interface MatchingAssessment {
  method: typeof MATCHING_METHOD;
  sameRecordingProbability: number | null;
  candidates: { lagSeconds: number; modelScore: number }[];
  differentMaster: boolean | null;
  ambiguous: boolean;
  outOfDistribution: boolean;
  abstain: boolean;
  decisionSource: 'deterministic' | 'model';
}

function empty(outOfDistribution: boolean): MatchingAssessment {
  return {
    method: MATCHING_METHOD, sameRecordingProbability: null, candidates: [], differentMaster: null,
    ambiguous: true, outOfDistribution, abstain: true, decisionSource: 'deterministic',
  };
}

/** Advisory identity and mastering clues. Use the alignment engine for sample lag and gain. */
export function analyzeMatching(reference: DecodedAudio, candidate: DecodedAudio): MatchingAssessment {
  const measured = extractMatchingFeatures(reference, candidate);
  if (!measured) return empty(true);
  if (measured.silent) return empty(false);
  const { same, rank, master, thresholds, activeRanking, activeMatching } = matchingModel;
  const first = measured.candidates[0].features;
  const peak = first[matchingFeatureNames.indexOf('peak')];
  const consistency = first[matchingFeatureNames.indexOf('segmentAgreement')];
  const ambiguous = measured.ambiguous || (peak >= .35 && consistency < .5);
  const probability = predictProbability(same, first);
  const candidates = measured.candidates.map(({ lagSeconds, features }) =>
    ({ lagSeconds, modelScore: predictProbability(rank, features) }));
  if (activeRanking) candidates.sort((a, b) => b.modelScore - a.modelScore);
  const masterScore = !ambiguous && probability >= thresholds.high ? predictProbability(master, first) : null;
  return {
    method: MATCHING_METHOD,
    sameRecordingProbability: probability,
    candidates,
    differentMaster: masterScore === null ? null : masterScore >= thresholds.master,
    ambiguous,
    outOfDistribution: false,
    abstain: ambiguous || (probability > thresholds.low && probability < thresholds.high),
    decisionSource: activeMatching ? 'model' : 'deterministic',
  };
}
