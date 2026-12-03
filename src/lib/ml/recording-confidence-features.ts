import type { RecordingAlignment } from '../alignment/recording.ts';

export const alignmentConfidenceFeatures = ['correlation', 'agreement', 'logSupport', 'spanSeconds', 'logUncertaintyMs'];

/** Bounded inputs for the advisory confidence model. DSP owns the lag and condition. */
export function recordingConfidenceFeatures(result: RecordingAlignment) {
  const { alignment, agreement, segments } = result;
  const accepted = segments.filter(segment => segment.agrees);
  const span = accepted.length ? accepted.at(-1)!.referenceSeconds - accepted[0].referenceSeconds : 0;
  return [Math.abs(alignment.peakCorrelation), agreement, Math.log1p(accepted.length), Math.min(30, span),
    Math.log1p(1000 * alignment.lagUncertainty / alignment.sampleRate)];
}
