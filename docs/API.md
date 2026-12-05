# LabSound engine API — v1 (frozen for wave 1)

Types come from `src/contracts/index.ts`. All functions are pure TypeScript, run in
Node (Vitest) and browsers (main thread or workers), with no DOM dependency unless
stated. Owner of implementation: **Sol**. Owner of independent reference tests:
**Astra** (`tests/reference/**`, golden data in `fixtures/golden/**`). Neither may
edit the other's paths. Changing a signature requires an ADR and Opus approval.

## `src/lib/dsp/fft.ts`
- `fftReal(input: Float64Array | Float32Array): { re: Float64Array; im: Float64Array }` — length N power of two, returns full N-point complex DFT, **unnormalised** forward transform `X[k] = Σ x[n] e^{-2πikn/N}`.
- `fftComplex(re: Float64Array, im: Float64Array, inverse?: boolean): void` — in place; inverse divides by N.
- `ifftReal(re: Float64Array, im: Float64Array): Float64Array` — returns real part of inverse (1/N normalised).

## `src/lib/dsp/window.ts`
- `makeWindow(name: WindowName, n: number, periodic?: boolean): Float64Array` — default `periodic = true` (DFT-even) for spectral analysis.
- `coherentGain(w): number` (= Σw/N), `enbwBins(w): number` (= N Σw² / (Σw)²).

## `src/lib/dsp/spectrum.ts`
- `amplitudeSpectrumDb(x: Float32Array|Float64Array, sampleRate: number, opts: { window: WindowName; fftSize?: number; dbFloor?: number }): { freqs: Float64Array; db: Float64Array }`
  One-sided, bins 0..N/2. Amplitude scaling: `|X[k]| * 2 / (N * CG)` for 0<k<N/2, `|X[k]|/(N*CG)` for DC and Nyquist, then `20 log10`, floored at dbFloor (default -200). A full-scale (peak 1.0) bin-centred sine reads 0.00 dBFS ±0.01 with any window.

## `src/lib/dsp/stft.ts`
- `stft(x: Float32Array, sampleRate: number, cfg: AnalysisConfig): Spectrogram` — frames `k = 0..floor((L - (center?0:N)) / hop)`; when `center` the signal is zero-padded by N/2 at both ends and frame k is centred at sample `k*hop`. Same amplitude scaling as above for `'amplitude'`.

## `src/lib/dsp/resample.ts`
- `resample(x: Float32Array, fromRate: number, toRate: number, opts?: { quality?: 'high' | 'medium' }): Float32Array` — band-limited windowed-sinc. `high`: passband ripple ≤ 0.01 dB to 0.45·min(fs), stopband ≥ 100 dB attenuation beyond 0.5·min(fs) (Kaiser). Output length `round(L * toRate / fromRate)`. Zero group delay (linear-phase, compensated). Identity when rates equal (returns a copy).

## `src/lib/dsp/quantize.ts`
- `quantize(x: Float64Array, bits: number, opts?: { dither?: 'none' | 'tpdf'; seed?: number }): { codes: Int32Array; y: Float64Array }` — mid-tread: `code = round(x * 2^(bits-1) + d)` clamped to `[-2^(bits-1), 2^(bits-1)-1]`, `y = code / 2^(bits-1)`. TPDF dither `d` = sum of two independent uniform [-0.5, 0.5) LSB from a seeded `mulberry32(seed)`.
- `mulberry32(seed: number): () => number` — exported deterministic PRNG in [0,1).

## `src/lib/dsp/fourier.ts` (Fourier Factory)
- `seriesCoefficients(shape: 'sine'|'square'|'triangle'|'sawtooth', harmonics: number): { n: number; amp: number; phase: number }[]` — sine-series amplitudes with phase in radians such that `x(t) = Σ amp_n · sin(2π n f t + phase_n)` equals the canonical unit-amplitude waveform (square: 4/(πn) odd n; triangle: 8/(π²n²) odd n, alternating sign encoded as phase π; sawtooth (rising): 2/(πn) with phase π for even n (i.e. `(-1)^{n+1}`)).
- `synthesize(partials, f0: number, sampleRate: number, length: number): Float64Array` — partials above Nyquist are omitted (band-limited).

## `src/lib/loudness/bs1770.ts`
- `measureLoudness(channels: Float32Array[], sampleRate: number, opts?: { range?: TimeRange; channelWeights?: number[] }): LoudnessReport` — ITU-R BS.1770-5 K-weighting (filter coefficients recomputed for any sample rate via the bilinear-transform formulation used by libebur128), 400 ms blocks with 75 % overlap, absolute gate −70 LUFS, relative gate −10 LU; momentary (400 ms) and short-term (3 s) max; LRA per EBU Tech 3342; true peak with ≥4× oversampling (polyphase FIR) in dBTP. Default channel weights: 1.0 for channels 0–2, 1.41 for 3–4 of 5-ch only if layout declared; stereo = [1,1]. Returns `integratedLufs: null` if no block passes the gates.
- `decideGain(reports: Record<string, LoudnessReport>, referenceId: string, opts?: { maxTruePeakDbtp?: number /* default -1 */ }): GainDecision` — gains so all match reference loudness, then common attenuation so every corrected true peak ≤ maxTruePeak. Never positive overall gain that would clip.

## `src/lib/alignment/xcorr.ts`
- `estimateLag(ref: Float32Array, cand: Float32Array, sampleRate: number, opts?: { maxLagSamples?: number }): AlignmentResult` (ids filled as `'ref'`/`'cand'`) — FFT normalised cross-correlation; integer peak then parabolic (or documented) sub-sample refinement; polarity from sign of peak. Sign convention per contract: `cand[n + lag] ≈ ref[n]`.
- `applyLag(x: Float32Array, lag: number): Float32Array` — integer or fractional (windowed-sinc fractional delay) shift such that applying `-lag` result aligns cand onto ref.

## `src/lib/experiments/stats.ts`
- `binomialTail(k: number, n: number, p?: number): number` — exact `P(K ≥ k)`, stable for n ≤ 1000 (log-space).
- `clopperPearson(k: number, n: number, alpha?: number): [number, number]` — exact two-sided CI.

## `src/lib/experiments/abx.ts`
- `createAbx(config: ExperimentConfig, rng?: () => number): AbxSession` where default rng uses `crypto.getRandomValues`.
- `AbxSession`: `{ state: 'configure'|'ready'|'trial'|'completed'|'invalid'; current(): number; record(slot: 'A'|'B'|'X'): void; answer(a: 'A'|'B'): void; invalidate(reason: string): void; result(): ExperimentResult; publicView(): { trialIndex: number; n: number; state } }` — `publicView` and anything rendered before completion must not expose `xIs`. Answers are final; `answer` after completion throws.

## `src/lib/audio/*`
- `sniffContainer(bytes: Uint8Array): Container`
- `parseWav(bytes: Uint8Array): DecodedAudio & { descriptor: Partial<SourceDescriptor> }` — PCM 8/16/24/32-bit int, 32/64-bit float, WAVE_FORMAT_EXTENSIBLE; exact integers in `int`.
- `parseAiff(bytes)` — AIFF/AIFC (NONE/sowt/fl32) same shape.
- `decodeFlac(bytes)` — pure TS FLAC decoder (RFC 9639) for 4–32-bit, 1–8 ch, verifies frame CRC-16 and STREAMINFO MD5 when present (`descriptor.valid`).
- `parseDsf(bytes)` / `parseDff(bytes)` — metadata + raw bitstream access (wave 2).
- `decodeFile(bytes, ctx?)` (browser) — routes to TS decoders; lossy via WebCodecs `AudioDecoder` where supported else `OfflineAudioContext` created **at the file's native rate** (header-parsed) so `decodeAudioData` does not resample; records `decoder.path`.

## `src/lib/playback/engine.ts` (browser) + `public/worklets/transport-processor.js`
- `PlaybackEngine.create(opts?: { sinkId?: string }): Promise<PlaybackEngine>` — one shared AudioContext (latencyHint 'playback'), created only after a user gesture.
- `load(slot: string, audio: DecodedAudio, gainDb?: number): Promise<void>` — resamples once with `resample()` to context rate if needed and records a ProcessingRecord.
- `play()`, `pause()`, `stop()`, `seek(frame)`, `setLoop(range|null)`, `switchTo(slot)` — switch is sample-synchronous: same position, fixed symmetric 5 ms equal-power crossfade for every switch.
- `setVolumeDb(db)` (default −18 dB, max 0), `diagnostics(): DeviceDiagnostic`, `onState(cb)`, `dispose()`.

## Wave 2 API

The sampling and stereo routines accept `Float32Array | Float64Array` for audio buffers unless a narrower type is listed. They produce Float64 analysis data and preserve their inputs. See [room engine methods](science/rooms-engine.md) for conventions, limits and independent validation.

### `src/lib/dsp/sampling.ts`

- `aliasFrequency(f: number, fs: number): number` folds a real tone in Hz into the closed interval `[0, fs/2]`.
- `sampleAnalytic(fn: (t: number) => number, fs: number, t0: number, n: number): Float64Array` evaluates `fn` at `t0 + i/fs` seconds.
- `reconstructSinc(samples, fs: number, tPoints: ArrayLike<number>, opts?: ReconstructionOptions): { values: Float64Array; errorEstimate: Float64Array }` interpolates a zero-extended grid starting at time zero. `ReconstructionOptions` has `kernel: 'ideal-truncated' | 'kaiser'` and positive integer `halfWidth` in samples. The default is Kaiser with half-width 32 and β = 8.6. Each estimated error is the absolute difference from a second kernel width.
- `zeroOrderHold(samples, fs: number, tPoints: ArrayLike<number>): Float64Array` holds a value over each half-open sample interval and returns zero outside the covered intervals. This is the staircase comparison. A DAC's band-limited output follows a reconstruction filter.
- `quantizationStats(x: Float64Array, bits: number, dither: QuantizationDither | { dither: QuantizationDither; seed?: number })` returns `codes: Int32Array`, `y: Float64Array`, `mean` and population `variance` (null for empty input), `histogram: { edges: Float64Array; counts: Float64Array; underflow: number; overflow: number }`, and `spectrum: { freqs: Float64Array; db: Float64Array }`. Error is `y - x`. The histogram uses 32 half-open bins from −2 to +2 LSB. The one-sided amplitude spectrum is in dBFS with frequencies in cycles/sample. `QuantizationDither` is `'none' | 'tpdf'` and the default seed is 0.
- `snrIdeal(bits: number): number` gives `6.02 * bits + 1.76` dB for the undithered full-scale sine model.

### `src/lib/lossless/toy.ts`

- `encode(samples: Int32Array, bits: number, blockSize: number): Uint8Array` and `decode(bytes: Uint8Array): Int32Array` round-trip one signed PCM channel, 1–32 bits, with block sizes 1–65,535. The educational bitstream uses fixed-order prediction and one Rice parameter per block.
- `analyze(samples: Int32Array, bits: number, blockSize: number): ToyAnalysis` returns `bitsPerSample`, `blockSize`, `sampleCount`, `blocks: ToyBlockStats[]` and `totals`. Each block reports `start`, `sampleCount`, chosen `order` and `riceK`, `headerBits`, `riceParameterBits`, `warmupBits`, `residualBits`, `totalBits`, and `entropyByOrder` in bits per residual for orders 0–4 (null for an unavailable order). Totals include `pcmBits`, the stream and block `headerBits`, `riceParameterBits`, `warmupBits`, `residualBits`, `paddingBits` and byte-aligned `totalBits`.

### `src/lib/audio/flac.ts`

- `decodeFlac(bytes: Uint8Array, opts?: { stats?: boolean })` accepts `{ stats: true }` to add `stats: FlacFrameStats[]` to the decoded audio. The property is absent when omitted or false. The decoder keeps its existing PCM and integrity checks in both modes.
- `FlacFrameStats` has `blockSize` in samples per channel, raw header `channelAssignment`, `byteOffset` from the input start, `frameBytes` including header and CRC, and `subframes: FlacSubframeStats[]` in encoded order. Each subframe reports `type: 'constant' | 'verbatim' | 'fixed' | 'lpc'`, `order: number | null`, `wastedBits: number` and `ricePartitionOrder: number | null`. Order and partition order are null for constant and verbatim subframes.

### `src/lib/dsp/stereo.ts`

- `midSide(left, right): { mid: Float64Array; side: Float64Array }` uses `(L+R)/2` and `(L-R)/2`. `fromMidSide(mid, side): { left: Float64Array; right: Float64Array }` inverts that matrix.
- `correlation(left, right, window?: { start: number; end: number }): number | null` returns Pearson r over a half-open sample range, or over the whole buffer by default. Empty and zero-variance windows return null. `runningCorrelation(left, right, window: number): Float64Array` reports trailing full windows of the given sample count, with NaN for undefined values or incomplete leading windows.
- `vectorscopePoints(left, right, maxPoints: number): { x: Float64Array; y: Float64Array }` uniformly selects up to `maxPoints` input frames and rotates them to `x=(L-R)/√2`, `y=(L+R)/√2`.
- `panGains(p: number, law: PanLaw): { left: number; right: number }` maps `p ∈ [-1, 1]` from hard left to hard right. `PanLaw` is `'linear' | 'constant-power' | '-4.5dB'`. The −4.5 dB channel gains are the geometric mean of the linear and constant-power laws.
- `monoFold(left, right): Float64Array` gives `(L+R)/2`. `monoCompatibilityDb(left, right): number | null` returns the mono RMS level in dB relative to the root-sum-square of the stereo channel RMS levels. Exact cancellation with nonzero stereo energy gives −∞ dB. Zero stereo energy gives null.

## DSD API

Import these functions and types from `src/lib/dsd/index.ts`.

- `parseDsf(bytes: Uint8Array): ParsedDsd` and `parseDff(bytes: Uint8Array): ParsedDsd` return the container, version, native `sampleRate`, channel count and ordered `channelIds`, `blockSize` in bytes per channel, `bitOrder`, per-channel `sampleCount`, `durationSeconds`, `dataByteLength` and `metadataOffset`. `DsdRate` is `2822400 | 5644800 | 11289600 | 22579200`. Input bytes must remain available and unchanged for subsequent reads.
- `ParsedDsd.bitsAt(channel: number, startBit: number, count: number): Uint8Array` uses zero-based indices and returns at most `2^20` one-byte 0 or 1 values. `channelBits(channel: number): DsdBitSource` returns a bounded reader with `length` and `readBits(startBit, count)`. `DsdBits` accepts a `DsdBitSource` or a `Uint8Array` of unpacked 0 or 1 values.
- `densityTrace(bits: DsdBits, window: number): Float32Array` returns up to `2^20` fractions of ones over successive windows, including any partial final window.
- `deltaSigma(x: ArrayLike<number>, order: 1 | 2, osr: number): Uint8Array` returns up to `2^20` pedagogical one-bit samples. Inputs must be finite and within ±0.5. `createDeltaSigma(order: 1 | 2): (sample: number) => 0 | 1` creates a stateful model that accepts one input per tick of the one-bit clock.
- `dsdSpectrum(bits: DsdBits, fs: number, fftSize: number): { freqs: Float64Array; db: Float64Array }` uses the first `fftSize` bits, where `fftSize` is a power of two from 4 to 262144. The result is a one-sided Hann amplitude spectrum in Hz and dB relative to bipolar peak amplitude 1.0.
- `decimateToPcm(bits: DsdBits, fsDsd: number, targetRate: DsdPcmRate, opts?: DsdDecimationOptions): Float32Array` returns filtered, time-aligned mono PCM. Supported `targetRate` values are `88200 | 176400 | 352800`. Options are `startFrame`, `frameCount`, `headroomDb` and `signal`. The default range starts at frame zero and ends at `ceil(bits.length × targetRate / fsDsd)`. Each call returns at most `2^22` frames. Default headroom is 12 dB below PCM full scale for a 0 dB DSD tone at 50% modulation. Output above −1 dBFS sample peak raises `E_DECODE_FAILED`. Run long conversions in a worker.

The filter response, gain convention, format limits and fixture measurements are documented in [DSD World engine](science/dsd.md).

## Mastering API

Import from `src/lib/mastering/index.ts`. `StereoAudio` carries a positive integer `sampleRate` and `channels: readonly [Float32Array, Float32Array]` in left/right order. Channels are equal-length with finite PCM, including samples outside ±1. Stages preserve rate and frame count and treat input arrays as read-only. Metered operations require a rate of at least 3364 Hz.

- `master(chain: readonly MasteringStage[], audio: StereoAudio): MasteringResult` returns `{ audio, records, gainStaging: { input, output } }`. Each stage is `{ kind, options, bypass? }`. Stage kinds are `'gain'` with `{ gainDb }`, `'eq'`, `'compressor'`, `'limiter'` and `'clipper'` with the options below. Stages run in array order. Each active stage records its settings in a `ProcessingRecord` with `mode: 'experimental'`. Empty and all-bypassed chains return the input audio and zero records. Treat returned PCM as read-only when sharing it between consumers.
- `applyGain(audio, gainDb): StereoAudio` multiplies both channels by a constant amplitude gain.
- `designBiquad(sampleRate, options): BiquadCoefficients` returns normalized `[b0, b1, b2, a1, a2]` with denominator `1 + a1·z⁻¹ + a2·z⁻²`. `applyEq(audio, options): StereoAudio` applies that design independently to each channel. `BiquadOptions` takes `type` (`'low-shelf'`, `'peaking'`, `'high-shelf'`), `frequencyHz` and `gainDb`. Peaking takes optional `q`, shelves take optional `slope`. Both default to 1.
- `applyCompressor(audio, options): StereoAudio` takes `detector: 'rms' | 'peak'`, `thresholdDb`, `ratio`, `kneeDb`, `attackMs`, `releaseMs`, `makeupDb` and optional `rmsWindowMs` (10 ms). Time constants describe gain reduction in dB.
- `limitTruePeak(audio, options): TruePeakLimiterResult` takes `ceilingDbtp` in [−200, 0], optional `lookAheadMs` (5 ms) and `releaseMs` (50 ms). The returned `audio` is aligned to the input. `lookAheadFrames` reports the effective look-ahead and `postAttenuationDb` reports the signed whole-render correction.
- `applyClipper(audio, options): ClipperResult` takes `type: 'hard' | 'soft'` and `thresholdDbfs` in [−200, 0]. It returns `{ audio, affectedSampleCount }` where the count covers samples past the curve onset.
- `measureGainStaging(audio): GainStagingMeasurement` returns the existing `LoudnessReport` plus `plrDb` (true peak minus integrated LUFS, null if integrated LUFS is unavailable) and `clippedSampleCount` (samples with magnitude strictly greater than 1 across both channels).

Use rendered masters only in labeled Experimental playback. For stage equations, measurement conventions and validation, see [Mastering methods](science/mastering.md).

## ML and provenance API

- `analyzeMatching(reference: DecodedAudio, candidate: DecodedAudio): MatchingAssessment` from `src/lib/ml/index.ts` analyzes the first four seconds of each native 44.1/48 kHz mono/stereo PCM input. It returns `sameRecordingProbability` (or null), scored coarse `candidates`, `differentMaster` (boolean clue or null), `ambiguous`, `outOfDistribution`, `abstain` and `decisionSource`. Candidate lag in seconds is positive when the candidate starts later in the buffer than the reference, so `candidate[t + lag] ≈ reference[t]`. The supplied v1 weights leave candidates in deterministic peak order and set `decisionSource` to `'deterministic'`. Consumers use `estimateLag` for sample alignment and `decideGain` for loudness gain. See the [matching model card](ml/MODEL_CARD_matching.md).
- `analyzeProvenance(audio: DecodedAudio): ProvenanceAssessment` from `src/lib/provenance/index.ts` accepts native 44.1/48 kHz losslessly decoded integer PCM (16/24 bits, one or two channels, at least four seconds, signed `int` codes present). It returns `status` as `'consistent-with-lossy' | 'no-evidence' | 'inconclusive'`, a `reason`, a nullable `priorLossyProbability` and nullable `evidence`. Reasons include `'unsupported-input'`, `'insufficient-signal'`, `'out-of-distribution'`, `'uncertain-score'` and `'model-evidence'`. Evidence includes a 12 kHz-to-Nyquist spectrogram with times in seconds, band edges in Hz and band powers in mean-square dBFS, an optional cutoff estimate with empirical bounds in Hz, `effectiveBits` and `lsbOneFraction`. See the [provenance model card](ml/MODEL_CARD_provenance.md) for release gates and interpretation.
- `extractMatchingFeatures` and `extractProvenanceFeatures` expose the versioned feature vectors or return null for unsupported PCM. `predictProbability(model: BinaryModel, features: ArrayLike<number>, calibrated?: boolean): number` from `src/lib/ml/evaluator.ts` evaluates trusted schema-1 logistic or histogram gradient-boosting weights. Calibration is enabled by default. All functions use local CPU computation and preserve input arrays.

## Encoders API

Import `encodeVariant`, `capabilities` and their types from `src/lib/encode/index.ts`.

- `encodeVariant(input: EncodeInput, spec: EncodeSpec, options?: EncodeOptions): Promise<EncodedVariant>` takes `{ channels: Float32Array[], sampleRate: number }` with nonempty, finite, equal-length PCM and an integer rate in Hz. It processes audio locally in a worker and leaves the input buffers attached. Treat them as read-only until the promise settles. Input PCM and encoded output are each capped at 256 MiB.
- `EncodeSpec` is `{ codec, bitrateKbps?, vbrQuality?, mode? }` for `'mp3' | 'vorbis' | 'opus' | 'aac' | 'flac'`. MP3 accepts `'cbr'` with a valid MPEG bitrate (default 128 kbps) or `'vbr'` with LAME quality in [0, 10), default 4 in VBR mode. Supplying only `vbrQuality` selects VBR. Vorbis accepts `'vbr'` with quality from −1 to 10 (default 3). Opus and AAC accept `'cbr'` or `'vbr'` with `bitrateKbps` (default 128), subject to WebCodecs support for the requested configuration. Opus defaults to VBR and AAC to CBR. FLAC accepts `'16-bit'` or `'24-bit'` (default). Only FLAC accepts more than two channels (up to eight).
- `EncodeOptions` is `{ signal?: AbortSignal, onProgress?: (fraction: number) => void }`. Progress is the fraction of input accepted, with 1 reserved for a finished file. Aborting terminates the worker and rejects with `E_CANCELLED`. Unsupported codec settings reject with `E_UNSUPPORTED_CODEC`.
- `EncodedVariant` carries `{ bytes: Uint8Array, mime, container, encoder: { name, version, settings }, expectedDelay?, padding? }`. When available, the timing fields describe the stream's declared priming and end padding in samples per channel at the decode rate (48 kHz for Opus). Use `decodeFile(bytes)` to interpret the container timing, then measure any residual lag with the existing comparison pipeline.
- `capabilities(): Promise<CodecCapability[]>` returns entries with `codec`, `supported`, `backend` (`'wasm' | 'webcodecs' | 'typescript'`) and an optional reason. WebCodecs entries probe the default stereo configuration at 48 kHz. `encodeVariant` separately checks the requested configuration. The probe does not download the WASM binaries.

See [Encoders](science/encoders.md) for codec versions, settings, timing evidence and third-party notices.

## GPU compute API

`src/lib/gpu/index.ts` exports async versions of the CPU analysis functions. It
also exports `GpuCompute` for callers that want independent device lifetimes,
and `src/lib/gpu/worker.ts` exports `GpuWorker` with the same analysis methods.

- `gpuAvailable(): Promise<boolean>` checks the secure context, adapter, device,
  limits and completion of a compute probe.
- `fftReal(input, options?): Promise<{ re: Float64Array; im: Float64Array }>`
  returns the full unnormalised DFT. GPU calculations use Float32. The CPU
  handles FFT sizes outside the GPU range of 256–16,384.
- `fftRealBatch(input, fftSize, options?)` does the same for consecutive
  complete transforms in a flat input array. Each output is in batch order.
- `stft(input, sampleRate, config, options?): Promise<Spectrogram>` preserves
  CPU window, bin, endpoint and frame-centre conventions for amplitude and
  PSD. The result contains frame-major dB values.
- `estimateLag(ref, cand, sampleRate, options?): Promise<AlignmentResult>`
  accepts `maxLagSamples` alongside the execution options and uses the CPU
  sign convention `cand[n + lag] ≈ ref[n]`. The GPU path uses tiled FFT
  correlation and Float64 peak refinement. Wide searches and ill-conditioned
  scores use the CPU reference.
- `options.backend` is `'auto'` by default. Use `'cpu'` for the reference or
  `'gpu'` to try WebGPU regardless of the threshold. Unavailable devices,
  unsuitable inputs and failed GPU jobs fall back to CPU. Use
  `options.onMetrics` to identify the actual backend, fallback reason and
  measured phase latencies in milliseconds.
- Pass `options.signal` to cancel. `disposeGpu()` or `GpuCompute.dispose()`
  releases the cached device. Device loss also drops the cache, so later
  requests can acquire a new device.
- `new GpuWorker({ autoWork? })` runs the same operations in a dedicated
  module worker. Inputs stay owned by the caller. Array results transfer back
  from the worker. Canceling an active request releases its worker and the
  next request starts a fresh one. `GpuWorker.dispose()` is terminal.

See [WebGPU compute evidence](science/gpu.md) for the workload policy,
numerical tolerances and validation.

## Worker protocol v1

`src/lib/worker-client/index.ts` exports `AnalysisClient`. Its methods return promises.

- `decode(bytes: Uint8Array, options?)` returns `FileAudio` with the native PCM and source descriptor.
- `stft(input: Float32Array, sampleRate, config: AnalysisConfig, options?)` returns `Spectrogram`.
- `compare(ref: DecodedAudio, cand: DecodedAudio, options?)` returns the `labsound.compare@1` `Comparison`.
- `loudness(channels: Float32Array[], sampleRate, options?)` returns `LoudnessReport`. Its options also accept `range` and `channelWeights` from `measureLoudness`.

Pass `{ signal?: AbortSignal, onProgress?: (fraction: number) => void }` to each
method. Progress is a fraction in `[0, 1]` for the whole operation. Its steps
represent work completed. Cancelled promises reject with `E_CANCELLED`.
`dispose()` cancels outstanding work and terminates the client permanently.
The client serializes requests and supplies an in-thread implementation when
module worker startup fails. WAV, RF64, AIFF and FLAC decode in the worker.
When a container needs `OfflineAudioContext`, the worker replies with
`E_UNSUPPORTED_CODEC` and `params.reason: 'offline-audio-context-required'`.
The client then calls `decodeFile` on the main thread, where browser codec
support applies. DSD still uses the separate `decodeDsdFile` API.

The module worker receives `{ v: 1, id, op, payload }`. Use increasing positive
safe-integer IDs per worker and submit one active request at a time. Payloads
are `{ bytes }`, `{ input, sampleRate, config }`, `{ ref, cand }` and
`{ channels, sampleRate, config? }` for `decode`, `stft`, `compare` and
`loudness` respectively. To cancel, send `{ v: 1, id, op: 'cancel', payload: null }`
with the active ID. Every response echoes `{ v: 1, id }` and has one of these bodies.

| `type` | Fields |
| --- | --- |
| `progress` | `fraction` |
| `result` | `result` with the method's return value |
| `error` | `code` and `params` from `LabSoundError` |

Raw worker callers give up ownership of their transfer-list buffers at
`postMessage`, including every view backed by those buffers. The client keeps
caller inputs usable by transferring separately allocated copies. Keep input
contents stable until the promise settles. Result buffers transfer to the
caller, who owns them even after disposal. Aligned comparison output may be
a subarray of a transferred buffer.

`src/lib/memory/budget.ts` exports `estimateDecodeBytes(descriptor)`,
`estimateStftBytes(inputFrames, config)`, `deviceBudget()` and
`admit(estimate, budget?)`. Estimates are bytes. Admission gives a `status`
of `'ok'` or `'needs-excerpt'` and a reason code. Use admission before starting
the operation when the file or excerpt geometry is known.

See [Analysis workers](science/workers.md) for memory accounting and cancellation boundaries.
