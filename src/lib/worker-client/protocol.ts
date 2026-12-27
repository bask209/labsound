import type { AlignmentResult, AnalysisConfig, DecodedAudio, ErrorCode, LoudnessReport, Spectrogram } from '../../contracts';
import type { AlignmentSource } from '../alignment/recording';
import type { RecordingMatch } from '../ml/recording-confidence';
import type { ProvenanceExcerpt, RecordingProvenance } from '../provenance/recording';
import type { FileAudio } from '../audio/decode';
import type { DecodeRange } from '../audio/pcm';
import type { Comparison } from '../compare/pipeline';
import type { DiagnosticReport } from '../gpu/diagnostic';
import type { DisplayRequest, DisplayResult, DisplayStatusRequest } from '../gpu/display';
import type { BackendEvidence } from '../gpu/select';
import type { AveragedSpectrum } from '../dsp/avgspec';
import type { Landmarks } from '../../components/spectro/findLandmarks';
import type { measureLoudness } from '../loudness/bs1770';

export const ANALYSIS_VERSION = 1;
export const MAIN_THREAD_AUDIO_REASON = 'offline-audio-context-required';

export type LoudnessConfig = NonNullable<Parameters<typeof measureLoudness>[2]>;

/** One source at the output rate, before gain. `report` measures it with the gain applied (null when no gain was given). */
export interface PlaybackRender { rendered: Float32Array[]; report: LoudnessReport | null }

interface Operations {
  decode: { payload: { bytes: Uint8Array; workspaceBytes?: number; range?: DecodeRange }; result: FileAudio };
  stft: { payload: { input: Float32Array; sampleRate: number; config: AnalysisConfig; landmarks?: boolean }; result: Spectrogram & { landmarks?: Landmarks } };
  displayStft: { payload: DisplayRequest; result: DisplayResult };
  gpuDiagnostic: { payload: null; result: DiagnosticReport };
  displayStatus: { payload: DisplayStatusRequest; result: BackendEvidence };
  averageSpectrum: { payload: { input: Float32Array; sampleRate: number }; result: AveragedSpectrum | null };
  compare: { payload: { ref: DecodedAudio; cand: DecodedAudio; workspaceBytes?: number; prealigned?: AlignmentResult }; result: Comparison };
  matching: {
    payload: { ref: AlignmentSource; cand: AlignmentSource; pcmPort: MessagePort; workspaceBytes: number };
    result: RecordingMatch;
  };
  provenance: { payload: { excerpts: ProvenanceExcerpt[]; workspaceBytes: number }; result: RecordingProvenance };
  playbackRender: {
    payload: { channels: Float32Array[]; sampleRate: number; playbackRate: number; gainDb: number | null };
    result: PlaybackRender;
  };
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
