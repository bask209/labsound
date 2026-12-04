import type { AnalysisConfig, DecodedAudio, ErrorCode, LoudnessReport, Spectrogram } from '../../contracts';
import type { FileAudio } from '../audio/decode';
import type { Comparison } from '../compare/pipeline';
import type { DiagnosticReport } from '../gpu/diagnostic';
import type { DisplayRequest, DisplayResult, DisplayStatusRequest } from '../gpu/display';
import type { BackendEvidence } from '../gpu/select';
import type { AveragedSpectrum } from '../dsp/avgspec';
import type { ProvenanceAssessment } from '../provenance';
import type { measureLoudness } from '../loudness/bs1770';

export const ANALYSIS_VERSION = 1;
export const MAIN_THREAD_AUDIO_REASON = 'offline-audio-context-required';

export type LoudnessConfig = NonNullable<Parameters<typeof measureLoudness>[2]>;

interface Operations {
  decode: { payload: { bytes: Uint8Array; workspaceBytes?: number }; result: FileAudio };
  stft: { payload: { input: Float32Array; sampleRate: number; config: AnalysisConfig }; result: Spectrogram };
  displayStft: { payload: DisplayRequest; result: DisplayResult };
  gpuDiagnostic: { payload: null; result: DiagnosticReport };
  displayStatus: { payload: DisplayStatusRequest; result: BackendEvidence };
  averageSpectrum: { payload: { input: Float32Array; sampleRate: number }; result: AveragedSpectrum | null };
  compare: { payload: { ref: DecodedAudio; cand: DecodedAudio; workspaceBytes?: number }; result: Comparison };
  provenance: { payload: { audio: DecodedAudio }; result: ProvenanceAssessment };
  loudness: {
    payload: { channels: Float32Array[]; sampleRate: number; config?: LoudnessConfig };
    result: LoudnessReport;
  };
}

export type AnalysisOp = keyof Operations;
export type AnalysisResult<Op extends AnalysisOp = AnalysisOp> = Operations[Op]['result'];
export type AnalysisTask = { [Op in AnalysisOp]: { op: Op; payload: Operations[Op]['payload'] } }[AnalysisOp];

interface Envelope {
  v: typeof ANALYSIS_VERSION;
  id: number;
}

export type AnalysisRequest = Envelope & (AnalysisTask | { op: 'cancel'; payload: null });
export type ReplyBody = (
  | { type: 'progress'; fraction: number }
  | { type: 'result'; result: AnalysisResult }
  | { type: 'error'; code: ErrorCode; params: Record<string, string | number> }
);

export type AnalysisReply = Envelope & ReplyBody;
