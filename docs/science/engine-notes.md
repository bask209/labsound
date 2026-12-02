# LabSound scientific engine

## Fourier analysis and PCM

The forward DFT uses the negative exponential and has no scale factor. The inverse divides by N. The Float64 FFT iterates through radix-2 stages, fusing adjacent stages where possible. Each plan precomputes bit-reversal indices and twiddles. Plans through 262,144 points are retained between calls.

The windows are cosine sums `w[j] = Σ a[m] cos(2πmj/D)`. For the periodic form, D = N. For the symmetric form, D = N − 1. Both give a unit coefficient for N = 1. Coherent gain is Σw/N and equivalent noise bandwidth in bins is NΣw²/(Σw)².

| Window | Signed cosine coefficients in order |
| --- | --- |
| Rectangular | 1 |
| Hann | 0.5, −0.5 |
| Hamming | 0.54, −0.46 |
| Blackman | 0.42, −0.5, 0.08 |
| Minimum four-term Blackman–Harris | 0.35875, −0.48829, 0.14128, −0.01168 |
| Flat top | 0.21557895, −0.41663158, 0.277263158, −0.083578947, 0.006947368 |

The one-sided amplitude spectrum divides by Σw and doubles interior bins. DC and Nyquist are single-sided already. The default spectrum FFT length is the next power of two at least as long as the input. A shorter input is zero-extended into the N-point analysis window and a longer input is truncated to its first N samples. Coherent-gain calibration puts a full-length, bin-centred, unit-peak sine at 0 dBFS when its positive and negative windowed lobes are isolated. At bin 1, for example, Blackman's second cosine term contributes to the opposite lobe and the measured amplitude depends on sine phase.

STFT centres are sample indices. Centred frames start at k·hop − N/2 with zero extension. Uncentred frames start at k·hop and only complete frames are returned. PSD divides `|X|²` by `fs·Σw²` and doubles interior bins. For a one-sided PSD in linear units, summing the bins and multiplying by fs/N gives the window-weighted mean square. The FFT and spectral power are computed in Float64. STFT writes row-major Float32 dB using the chosen floor. It keeps reusable scratch arrays, packs even and odd samples into an N/2-point complex FFT, and converts a row of powers in a separate loop. The dB conversion's mantissa lookup and quadratic correction introduce less than 1.1 × 10⁻⁸ dB of approximation error before Float32 storage.

Fourier Factory harmonic counts are upper harmonic indices. It retains a partial exactly at Nyquist and omits partials above it. PCM quantization uses signed mid-tread codes with ties toward +∞ and saturation at both integer endpoints. Seeded TPDF adds two independent uniform half-LSB draws before rounding. Undeclared TPDF seeds default to zero for reproducibility.

## Sample-rate conversion

Let `s = min(1, toRate/fromRate)`. High quality uses a low-pass sinc at 0.475s cycles per input sample, midway across the transition from 0.45s to 0.50s. It uses a Kaiser window with β = 11.5 and radius R = ceil(92/s) input samples. The resulting 2R + 1 tap positions include the endpoints, with coefficients zero outside the fractional kernel support. The Kaiser order estimate with transition width 2π·0.05s and nominal rejection near 113 dB gives an order near 146/s. The chosen order of at least 184/s gives transition margin. Medium quality uses cutoff 0.45s, β = 7.5 and R = ceil(40/s).

Each phase is normalised to unity DC gain. Reduced integer rate ratios advance an exact rational phase accumulator. Standard audio rates use one precomputed kernel per rational phase. Large phase counts use a bounded grid with linear interpolation between adjacent phase outputs. The phase banks cache up to four filters, with each bank limited to 262,144 coefficients. Both ends use zero extension. The output sample at index j is centred at j·fromRate/toRate, so the filter adds zero nominal group delay. Equal rates return a copy. The result length is round(L·toRate/fromRate).

The sine tests measure steady-state amplitude after excluding convolution edges. The sampled passband fractions of the lower rate are 0.01, 0.20, 0.40, 0.445 and 0.45. Downsampling cases exercise aliases from 0.50, 0.505 and 0.53 of the lower rate. Upsampling tests measure images of tones at 0.45, 0.47 and 0.495 of the input rate. These are measured checkpoints for the four listed ratios.

| Conversion in Hz | High-quality taps | Largest measured passband deviation | Weakest measured rejection | Median time for 10 s mono | Input throughput |
| --- | ---: | ---: | ---: | ---: | ---: |
| 44,100 → 48,000 | 185 | 0.0000133 dB | 116.89 dB | 165.6 ms | 2.66 Msample/s, 60.4× realtime |
| 48,000 → 44,100 | 203 | 0.0000155 dB | 113.41 dB | 164.6 ms | 2.92 Msample/s, 60.8× realtime |
| 96,000 → 48,000 | 369 | 0.0000135 dB | 113.68 dB | 314.4 ms | 3.05 Msample/s, 31.8× realtime |
| 192,000 → 48,000 | 737 | 0.0000132 dB | 114.09 dB | 621.0 ms | 3.09 Msample/s, 16.1× realtime |

## Loudness and true peak

The K-weighting filter cascades a high shelf and an RLB high-pass. Bilinear prewarping recomputes the coefficients from the pole frequencies and Q values at the input sample rate using the libebur128 formulation. The RLB numerator is [1, −2, 1]. The selected interval starts the filter states at zero. The rate must place the shelf pole frequency below Nyquist.

Integrated loudness uses complete 400 ms blocks every 100 ms. The relative threshold is 10 LU below the loudness of the absolute-gated blocks. The absolute threshold is −70 LUFS. Momentary and short-term maxima use complete ungated 400 ms and 3 s windows on the same 100 ms grid. The LRA uses 3 s windows on that grid, applies a −70 LUFS absolute gate and a relative gate 20 LU below its absolute-gated mean, then subtracts the empirical 10th percentile from the 95th percentile using nearest ranks. An interval shorter than a window yields a null maximum for that window size. LRA requires at least two surviving windows.

Mono and stereo use unity channel weights by default. Other layouts use the supplied per-channel weights, such as 1.41 for each surround in a declared 5.0 order and zero for an LFE channel. An undeclared multichannel layout uses unity weights and emits a layout note. Peaks and RMS include all channels and RMS uses their unweighted mean square. True peak maximises the absolute sample peaks and the output of a 65-tap Kaiser (β = 8.6) fractional interpolator at 8× below 96 kHz and at 4× otherwise. The interpolator uses a full Nyquist cutoff and zero extension at the measurement interval boundaries. It computes the maximum directly without materialising oversampled audio. A hard excerpt boundary can produce a higher true peak than the same material with a fade.

At 997 Hz the analytical 48 kHz K-filter gain is +0.691014 dB. The integrated loudness formula adds the +3.010300 dB stereo energy sum and the −0.691 LU calibration. For a peak-specified sine, converting to mean square first contributes −3.010300 dB.

| Stereo test signal | Expected | Measured |
| --- | ---: | ---: |
| 997 Hz, −20 dBFS peak per channel | −19.999986 LUFS | −19.999970 LUFS |
| 997 Hz, −20 dBFS RMS per channel | −16.989686 LUFS | −16.989670 LUFS |
| 1 kHz, −23 dBFS peak, 20 s | −23 LUFS | −22.993297 LUFS |
| 1 kHz, −33 dBFS peak, 20 s | −33 LUFS | −32.993297 LUFS |

For the five fixtures with both integrated and true-peak FFmpeg comparisons, the largest absolute differences were 0.03932 LU and 0.01046 dB against the printed, one-decimal summaries. Those fixtures include a quarter-rate tone with a −6.0103 dBFS sample peak and an analytical −3 dBTP intersample peak. The largest true-peak error against that analytical value was 0.000016 dB across 44.1, 48 and 96 kHz. A separate stepped-level fixture verifies integrated gating and LRA. The EBU cases above use synthesized tones. The full EBU test-vector suite and near-Nyquist true-peak accuracy have yet to be measured. [ITU-R BS.1770](https://www.itu.int/rec/R-REC-BS.1770/) · [EBU Tech 3341](https://tech.ebu.ch/publications/tech3341) · [EBU Tech 3342](https://tech.ebu.ch/publications/tech3342) · [libebur128](https://github.com/jiixyj/libebur128)

Gain matching adds the reference's integrated loudness minus each report's integrated loudness, then subtracts a shared nonnegative attenuation if the predicted maximum peak exceeds the ceiling. The default ceiling is −1 dBTP and it is capped at 0 dBTP. `headroomDbtp` measures the margin to 0 dBTP. The residual in `GainDecision` is algebraic. Remeasure the corrected audio to confirm it, particularly if gain changes which windows cross the absolute gate.

## Alignment

A positive lag means the candidate is late. The estimate seeks `cand[n + lag] ≈ ref[n]`. The bounded correlation uses a padded FFT and normalises the cross-products with the means and variances of each actual overlap. The default search spans up to one second each way. Each candidate overlap must contain at least half of the shorter input and 32 samples where available.

The highest absolute signed Pearson correlation supplies the integer lag and polarity. A parabola through the three adjacent, polarity-corrected scores refines the lag, except when the integer correlation already achieves unity within numerical tolerance. The uncertainty is the lag distance corresponding to a parabolic score drop of `sqrt((1 − r²)/overlap)`. It has a 0.05-sample floor and widens to encompass a competing peak when one is present. The score-drop formula is a heuristic for correlation noise. The resulting uncertainty and confidence have yet to be calibrated for real recordings.

Peaks within a factor of 1.05 of the best absolute correlation flag periodicity or repeated structure within the search window. Zero-variance and near-silent overlaps are excluded. A best correlation below 0.35 is incompatible. Peaks below 0.7 or at the search boundary are uncertain. The scalar primitive reports provenance-unknown alignment for an isolated strong peak. It has no evidence for clock drift, channel swaps or common-master provenance. For exact positive and negative synthetic delays the integer estimates matched. For injected delays of +11.36 and −6.28 samples the fine estimates were +11.356178 and −6.275742 samples. Applying the known inverse delay with the Kaiser interpolator gave interior residual power of −97.78 and −99.06 dB relative to the input power.

## ABX and statistics

ABX creation snapshots and freezes the configuration after caller-side setup. It starts ready and opens the trial on the first record or answer call. Each trial consumes one independent cryptographic draw by default. Injected draws support reproducible tests. Recording increments the A/B/X play counters. Answering closes the trial and advances the index. Incomplete and invalid results publish the number of answers submitted, an empty trial list and null inference fields. The completed result contains copies of the trial records, a chance-level p-value and a 95% interval. The configured alpha sets the run's significance criterion independently of the interval's confidence level.

Binomial probability accumulates with log-sum-exp. The Clopper–Pearson endpoints invert the regularized incomplete beta with a continued fraction and bisection. Exact BigInt binomial sums give 0.0206947326660 at 15/20 and 0.0576591491699 at 14/20 under chance 0.5. Tests also bracket confidence limits with exact rational tails. The seeded 10,000-trial sanity check produced 4,973 A and 5,027 B assignments, giving χ² = 0.2916 with one degree of freedom.

The playback transport routes X through a private alias and publishes `X` in state reports. The ABX exposure gate uses that label and reported frame positions. A locale switch preserves progress and assignments in the same tab. The resume record stores progress and an AES-GCM ciphertext in sessionStorage. A per-run non-extractable key lives in local IndexedDB. The app deletes the key when the run ends or the user discards it. A missing key, damaged ciphertext or legacy plaintext resume invalidates the run with `reasonResumeLost`. If the browser blocks sessionStorage, resume across navigation is unavailable.

The encryption prevents accidental assignment exposure in browser storage panels. A determined participant with developer tools can inspect live page memory or instrument the playback and decryption code. Closing a tab can leave an orphaned key after the browser clears the tab's resume record.

## Reproduction

Benchmarks used one Node 24.15.0 process on an AMD Ryzen 5 2600 CPU. The STFT benchmark used centred Hann amplitude analysis with a −200 dB floor, N = 2,048 and hop = 512, on a 10-minute 48 kHz Float32 mono 997 Hz sine. After processing a one-second warm-up, the three timed full calls took 2.614, 2.591 and 2.637 seconds including output allocation. Each produced 56,251 frames × 1,025 bins, or 230,629,100 dB-array bytes. The first-call process RSS high-water mark was 421,444 KiB. The three-run process high-water mark was 647,012 KiB. SRC timing used a 10-second 997 Hz mono tone with a one-second warm-up per conversion. It includes the output allocation and uses the warm phase bank.

Run the independent-reference tests and print numerical measurements with FFmpeg 7.0.2 on PATH.

```sh
LABSOUND_ENGINE_METRICS=1 NODE_OPTIONS=--v8-pool-size=1 UV_THREADPOOL_SIZE=1 RAYON_NUM_THREADS=1 \
  npx vitest run tests/unit --maxWorkers=1 --configLoader native --no-cache --no-fsModuleCache \
  --reporter=verbose --silent=false
```

The timing recipe runs from the repository root and excludes signal generation.

```sh
UV_THREADPOOL_SIZE=1 node --v8-pool-size=1 --expose-gc --input-type=module <<'JS'
import { stft } from './src/lib/dsp/stft.ts';
import { resample } from './src/lib/dsp/resample.ts';

const tone = (rate, seconds, peak) =>
  Float32Array.from({ length: rate * seconds }, (_, i) =>
    peak * Math.sin(2 * Math.PI * 997 * i / rate));

const rate = 48000;
const x = tone(rate, 600, 0.2);
const cfg = {
  fftSize: 2048, hopSize: 512, window: 'hann',
  scaling: 'amplitude', center: true, dbFloor: -200,
};
stft(x.subarray(0, rate), rate, cfg);
for (let run = 1; run <= 3; run++) {
  global.gc();
  const start = performance.now();
  const result = stft(x, rate, cfg);
  console.log('STFT', {
    run, ms: performance.now() - start, frames: result.frames, bins: result.bins,
    bytes: result.db.byteLength, maxRssKiB: process.resourceUsage().maxRSS,
  });
}

for (const [from, to] of [[44100, 48000], [48000, 44100], [96000, 48000], [192000, 48000]]) {
  const seconds = 10;
  const input = tone(from, seconds, 0.5);
  resample(input.subarray(0, from), from, to);
  const runs = [];
  for (let run = 0; run < 3; run++) {
    const start = performance.now();
    const output = resample(input, from, to);
    if (output.length !== to * seconds) throw new Error('Invalid output length');
    runs.push(performance.now() - start);
  }
  const median = runs.sort((a, b) => a - b)[1];
  console.log('SRC', {
    from, to, medianMs: median, realtime: seconds * 1000 / median,
    inputMSamplesPerSecond: from * seconds / median / 1000,
  });
}
JS
```
