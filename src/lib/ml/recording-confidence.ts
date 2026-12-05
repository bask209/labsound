import weights from '../../../public/models/matching-v2.json';
import type { RecordingAlignment } from '../alignment/recording.ts';
import { predictProbability, type BinaryModel } from './evaluator.ts';
import { recordingConfidenceFeatures } from './recording-confidence-features.ts';

export const RECORDING_CONFIDENCE = 'labsound.match.confidence@2';
const model = weights as { method: typeof RECORDING_CONFIDENCE; threshold: number; predictor: BinaryModel };

export interface RecordingMatch extends RecordingAlignment {
  confidenceMethod: typeof RECORDING_CONFIDENCE;
  advisoryScore: number | null;
  advisoryAbstains: boolean;
}

export function assessRecordingConfidence(result: RecordingAlignment): RecordingMatch {
  const advisoryScore = result.condition === 'stable' ?
    predictProbability(model.predictor, recordingConfidenceFeatures(result)) : null;
  return {
    ...result, confidenceMethod: RECORDING_CONFIDENCE, advisoryScore,
    advisoryAbstains: advisoryScore === null || advisoryScore < model.threshold,
  };
}
