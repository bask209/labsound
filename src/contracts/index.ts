/**
 * LabSound shared interface contract — v1.
 *
 * SINGLE SOURCE OF TRUTH for data exchanged between the scientific engine
 * (src/lib/**), workers, the AudioWorklet and the UI. Language-independent:
 * nothing in here may contain user-visible prose. UI text lives in src/lib/i18n.
 *
 * Conventions (normative, see docs/DECISIONS/ADR-003-dsp-conventions.md):
 *  - Time is carried as integer SAMPLE INDICES at a declared rate. Seconds are
 *    derived: t = index / sampleRate. Index 0 is the first decoded sample
 *    AFTER declared encoder delay has been removed (if `delayRemoved` is true).
 *  - Lag sign: `lagSamples = +k` means candidate B is LATE relative to A by k
 *    samples, i.e. B[n + k] ≈ A[n]. To align, read B starting at index k.
 *  - Amplitude full scale: float sample value 1.0 == 0 dBFS (sine peak 1.0 ->
 *    0 dBFS sample peak). Integer PCM of b bits maps x / 2^(b-1).
 *  - dB floor for log of zero: -200 dB (constant DB_FLOOR).
 *  - Channel order is the container's declared order; never silently downmixed.
 */

export const CONTRACT_VERSION = 1 as const;
export const DB_FLOOR = -200;

/* ------------------------------------------------------------------ */
/* Status vocabulary for diagnostics and claims                        */
/* ------------------------------------------------------------------ */

/** How we know a datum. Every diagnostic shown to users carries one. */
export type Evidence =
  | 'measured'        // computed by LabSound from actual data
  | 'reported'        // a browser/OS API reported it; not independently checked
  | 'inferred'        // derived from other data with stated assumptions
  | 'user-confirmed'  // the visitor declared it
  | 'unavailable'     // the platform does not expose it
  | 'unverified';     // claimed by metadata but not checked

export interface Datum<T> {
  value: T | null;
  evidence: Evidence;
  /** Stable i18n key explaining the source/caveat, e.g. 'diag.note.baseLatency'. */
  noteKey?: string;
}

/* ------------------------------------------------------------------ */
/* Errors                                                              */
/* ------------------------------------------------------------------ */

export type ErrorCode =
  | 'E_UNSUPPORTED_FORMAT'
  | 'E_UNSUPPORTED_CODEC'
  | 'E_UNSUPPORTED_LAYOUT'
  | 'E_UNSUPPORTED_BIT_DEPTH'
  | 'E_CORRUPT_HEADER'
  | 'E_TRUNCATED'
  | 'E_TOO_LARGE'
  | 'E_DECODE_FAILED'
  | 'E_CHECKSUM_MISMATCH'
  | 'E_CANCELLED'
  | 'E_NO_AUDIO_CONTEXT'
  | 'E_SINK_UNAVAILABLE'
  | 'E_GPU_UNAVAILABLE'
  | 'E_ALIGNMENT_UNCERTAIN'
  | 'E_LOUDNESS_UNDEFINED'
  | 'E_LEVEL_MISMATCH'
  | 'E_ABX_PLAYBACK_PEAK'
  | 'E_INTERNAL';

/** Errors are codes + structured params; UI localizes `errors.<code>`. */
export class LabSoundError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly params: Record<string, string | number> = {},
  ) {
    super(code);
    this.name = 'LabSoundError';
  }
}

/* ------------------------------------------------------------------ */
/* Sources and decoded audio                                            */
/* ------------------------------------------------------------------ */

export type Container = 'wav' | 'rf64' | 'aiff' | 'flac' | 'ogg' | 'mp3' | 'mp4' | 'webm' | 'dsf' | 'dff' | 'wv' | 'unknown';
export type Codec = 'pcm_int' | 'pcm_float' | 'flac' | 'alac' | 'mp3' | 'aac' | 'opus' | 'vorbis' | 'dsd' | 'wavpack' | 'unknown';

export interface SourceDescriptor {
  /** Random local ID (crypto.randomUUID); never derived from file name. */
  id: string;
  origin: 'builtin' | 'user-file' | 'generated';
  /** Only for builtin/generated sources. User file names stay in memory, opt-in display only. */
  builtinId?: string;
  container: Container;
  codec: Codec;
  /** Exact native sample rate in Hz (for DSD: the 1-bit rate, e.g. 2822400). */
  sampleRate: number;
  channels: number;
  /** Bits per sample for PCM/lossless; null for lossy (no defined bit depth). */
  bitsPerSample: number | null;
  /** Frames after delay/padding removal, if known. */
  frames: number;
  durationSeconds: number;
  byteLength: number;
  /** Encoder delay/padding in frames at sampleRate when declared or known. */
  encoderDelay: Datum<number>;
  encoderPadding: Datum<number>;
  delayRemoved: boolean;
  decoder: { name: string; version: string; path: 'ts-native' | 'webcodecs' | 'offline-audio-context' | 'wasm' };
  /** SHA-256 hex of original bytes (computed locally). */
  sha256?: string;
  /** For lossless/PCM: SHA-256 of canonical interleaved little-endian integer samples. */
  pcmSha256?: string;
  valid: boolean;
  /** FLAC only: whether a stored MD5 was checked against the decoded samples, or the file stores none (Astra 6.3 audit N9). */
  checksum?: 'verified' | 'absent';
}

/**
 * Decoded audio at NATIVE rate. Planar channels.
 * `int` holds exact integer samples for integer-PCM/lossless sources (Int32Array
 * per channel; a 32-bit int is exact here but NOT in `float`).
 * `float` is Float32 [-1, 1) used for rendering/playback; analysis that needs
 * more precision converts from `int` to Float64 on demand.
 */
export interface DecodedAudio {
  sourceId: string;
  sampleRate: number;
  channels: number;
  frames: number;
  float: Float32Array[];
  /** WAVE speaker mask, with planar channels in ascending mask-bit order. */
  channelMask?: number;
  int?: Int32Array[];
  bitsPerSample: number | null;
}

/** Worker/stream chunk, frames [startFrame, startFrame + frames). */
export interface DecodedChunk {
  sourceId: string;
  startFrame: number;
  frames: number;
  channels: Float32Array[];
}

export interface TimeRange {
  /** Inclusive start, exclusive end, sample indices at `sampleRate`. */
  start: number;
  end: number;
  sampleRate: number;
}

/* ------------------------------------------------------------------ */
/* Analysis                                                            */
/* ------------------------------------------------------------------ */

export type WindowName = 'rectangular' | 'hann' | 'hamming' | 'blackman' | 'blackman-harris' | 'flattop';

export interface AnalysisConfig {
  fftSize: number;     // power of two
  hopSize: number;
  window: WindowName;
  /** 'amplitude': |X|*2/(N*CG) so a full-scale bin-centred sine reads 0 dBFS. 'power': |X|^2/(N*ENBW-normalised). */
  scaling: 'amplitude' | 'psd';
  /** Frame k is centred at sample k*hop when true (zero padded at start); otherwise starts at k*hop. */
  center: boolean;
  dbFloor: number;
}

export interface Spectrogram {
  config: AnalysisConfig;
  sampleRate: number;
  frames: number;     // time frames
  bins: number;       // fftSize/2 + 1, DC..Nyquist
  /** Row-major [frame][bin] in dB (dBFS amplitude or dB re 1/Hz PSD per config). */
  db: Float32Array;
  /** Sample index at the centre of each frame. */
  frameCentres: Float64Array;
}

/* ------------------------------------------------------------------ */
/* Processing provenance                                               */
/* ------------------------------------------------------------------ */

export type ProcessingKind = 'trim' | 'delay' | 'gain' | 'polarity' | 'channel-swap' | 'resample' | 'decimate-dsd' | 'dither' | 'quantize' | 'encode' | 'decode' | 'effect';

export interface ProcessingRecord {
  kind: ProcessingKind;
  params: Record<string, number | string | boolean>;
  /** e.g. 'labsound.resample.sinc@1' */
  method: string;
  appliedTo: 'analysis' | 'playback' | 'both';
  /** Experimental effects must be labeled; they never feed Pure/Scientific playback. */
  mode: PlaybackMode;
}

/* ------------------------------------------------------------------ */
/* Alignment                                                           */
/* ------------------------------------------------------------------ */

export type AlignmentStatus = 'verified-controlled-source' | 'aligned-provenance-unknown' | 'uncertain' | 'incompatible';

export interface AlignmentResult {
  method: string;           // e.g. 'labsound.align.xcorr@1'
  referenceId: string;
  candidateId: string;
  sampleRate: number;       // rate at which lags are expressed
  coarseLag: number;        // integer samples (sign convention above)
  fineLag: number;          // fractional samples (coarse + sub-sample)
  lagUncertainty: number;   // ±samples (1 sigma or documented)
  driftPpm: number | null;
  overlap: TimeRange;       // in reference coordinates
  peakCorrelation: number;  // normalised [-1,1]
  polarityInverted: boolean;
  channelsSwapped: boolean;
  confidence: number;       // [0,1], calibrated where model is validated
  status: AlignmentStatus;
  reasonCodes: string[];    // i18n keys under 'align.reason.*'
  transformations: ProcessingRecord[];
}

/* ------------------------------------------------------------------ */
/* Loudness                                                            */
/* ------------------------------------------------------------------ */

export interface LoudnessReport {
  method: string;                 // 'labsound.bs1770-5@1'
  range: TimeRange;
  integratedLufs: number | null;  // null if undefined (e.g. all gated)
  momentaryMaxLufs: number | null;
  shortTermMaxLufs: number | null;
  loudnessRangeLu: number | null;
  samplePeakDbfs: number;
  truePeakDbtp: number;           // 4x oversampled per BS.1770 Annex 2
  rmsDbfs: number;
  crestFactorDb: number;
  channelWeights: number[];
  notes: string[];                // i18n keys
}

export interface GainDecision {
  referenceId: string;
  /** dB applied to each source id (negative = attenuation). */
  gainsDb: Record<string, number>;
  commonAttenuationDb: number;
  residualMismatchLu: number;
  headroomDbtp: number;
  status: 'matched' | 'matched-with-warning' | 'refused';
  reasonCodes: string[];
}

/* ------------------------------------------------------------------ */
/* Playback                                                            */
/* ------------------------------------------------------------------ */

export type PlaybackMode = 'pure' | 'scientific' | 'experimental';

export interface PlaybackState {
  status: 'idle' | 'loading' | 'ready' | 'playing' | 'paused' | 'error';
  mode: PlaybackMode;
  /** Active candidate slot (e.g. 'A','B','X' or source id). Hidden from UI in formal trials. */
  activeSlot: string | null;
  positionFrames: number;      // at context rate
  contextRate: number;
  loop: TimeRange | null;
  underruns: number;
  volumeDb: number;            // user volume, digital, applied identically to all slots
  /** Extra attenuation (dB, ≤ 0) applied because a loaded slot would otherwise play above full scale. */
  protectionDb?: number;
  /**
   * Frames actually rendered per public slot by the current output node (monotonic, never moved by seeks or loop
   * wraps; restarts at 0 with a new node). The two blinded X slots are reported together as 'X'.
   */
  renderedFrames?: Record<string, number>;
}

export interface DeviceDiagnostic {
  secureContext: boolean;
  requestedRate: Datum<number>;
  contextRate: Datum<number>;
  baseLatency: Datum<number>;
  outputLatency: Datum<number>;
  sinkSelectionSupported: boolean;
  sinkId: Datum<string>;
  sinkLabel: Datum<string>;
  outputChannels: Datum<number>;
  appProcessing: ProcessingRecord[];
  underruns: Datum<number>;
  routeChanges: number;
  bitPerfect: Datum<boolean>;   // always 'unavailable'/'unverified' in browsers
  webgpu: Datum<boolean>;
  crossOriginIsolated: boolean;
}

/* ------------------------------------------------------------------ */
/* Experiments                                                         */
/* ------------------------------------------------------------------ */

export interface ExperimentConfig {
  id: string;
  kind: 'abx' | 'casual';
  protocolVersion: string;   // 'labsound.abx@1'
  trials: number;            // predeclared N
  sourceA: string;
  sourceB: string;
  range: TimeRange;
  gainDecision: GainDecision | null;
  alpha: number;             // predeclared, default 0.05
  createdAt: string;         // ISO
}

export interface Trial {
  index: number;
  /** Hidden until completion. */
  xIs: 'A' | 'B';
  answer: 'A' | 'B' | null;
  playsA: number;
  playsB: number;
  playsX: number;
  durationMs: number;
  invalidated?: string;      // reason code
}

export interface ExperimentResult {
  config: ExperimentConfig;
  status: 'completed' | 'incomplete' | 'invalid';
  trials: Trial[];
  correct: number;
  n: number;
  pValue: number | null;     // one-sided exact binomial; null unless completed
  ci95: [number, number] | null; // Clopper–Pearson for accuracy
  invalidReason?: string;
  completedAt?: string;
}

/* ------------------------------------------------------------------ */
/* ML, capabilities, content                                           */
/* ------------------------------------------------------------------ */

export interface ModelCard {
  id: string;
  version: string;
  task: string;
  features: string[];
  trainingCommand: string;
  sha256: string;
  holdout: Record<string, number>;
  baseline: Record<string, number>;
  calibration: string;
  limitations: string[];
}

export type SupportLevel = 'supported' | 'partial' | 'browser-dependent' | 'unsupported' | 'untested';

export interface CapabilityRow {
  format: string;
  parse: SupportLevel;
  decode: SupportLevel;
  encode: SupportLevel;
  nativeRate: boolean;
  bitDepths: string;
  channels: string;
  delayPadding: string;
  path: string;
  license: string;
  validation: string; // test id(s) or 'pending'
}

export type CapabilityMatrix = CapabilityRow[];

export type Locale = 'en' | 'es';

/** Stable internal route id -> localized path segments. */
export type RouteId =
  | 'home' | 'museum' | 'challenges' | 'lab' | 'hearing' | 'results' | 'quality' | 'science' | 'glossary'
  | 'exhibit.waves' | 'exhibit.fourier' | 'exhibit.frequency' | 'exhibit.microscope'
  | 'exhibit.lossless' | 'exhibit.lossy' | 'exhibit.dsd' | 'exhibit.loudness'
  | 'exhibit.perception' | 'exhibit.stereo' | 'exhibit.mastering' | 'exhibit.hardware'
  | 'challenge.abx' | 'challenge.spot' | 'challenge.codec' | 'challenge.pitch' | 'challenge.memory' | 'challenge.volume' | 'challenge.stereo' | 'challenge.beyondcd' | 'challenge.detective' | 'privacy'
  | 'teachers' | 'guides' | 'guide.flacmp3' | 'guide.hires' | 'guide.lufs' | 'guide.fakeflac' | 'guide.abx' | 'guide.spectrogram';
