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
