# Science engine for the Digital Microscope, Lossless Compression and Stereo Space

## E04 · Digital Microscope

For a real sinusoid, let `r = |f| mod fs`. The apparent frequency is `min(r, fs − r)` in Hz. Sampling an analytic function uses `t0 + i/fs` in seconds. Reconstruction and hold take times relative to the first sample, so subtract `t0` when evaluating a shifted record.

For time `t`, the Whittaker–Shannon sum uses distances `d = t·fs − i` and weights `sinc(d) = sin(πd)/(πd)`, with `sinc(0) = 1`. Both kernels use the finite support `|d| ≤ halfWidth`, with samples outside the record set to zero. `ideal-truncated` uses a rectangular cutoff. `kaiser` multiplies by the Kaiser window with β = 8.6 and normalizes the full kernel at each fractional phase to unity DC gain before applying the zero extension. Both interpolate the original samples exactly at grid points.

The pointwise error estimate is the absolute difference from a second reconstruction using half the requested width rounded down. At width 1 the comparison uses width 2. This is an indication of sensitivity to kernel width. A small difference can occur near the record boundaries or Nyquist even when both estimates have appreciable error. Frequencies already folded by sampling remain aliased. The analytic multitone test covers tones at 5,317 and 17,829 Hz at 48 kHz, plus DC. With a Kaiser half-width of 32, maximum absolute error across 512 interior probes must stay below 0.001.

Use the label **Zero-order hold (staircase comparison)** for the half-open intervals `[i/fs, (i+1)/fs)` in the display. A DAC reconstruction filter produces a band-limited output.

The quantizer uses signed mid-tread PCM with step Δ = 2^(1−bits). It rounds toward the nearest code with half ties toward positive infinity and clamps to the signed range. The TPDF option adds two independent uniform draws of width one LSB before rounding, using a reproducible seed. Error is the normalized output minus the original, including clipping. Histogram bins have width Δ/8 and cover `[−2Δ, +2Δ)`. The underflow and overflow counts include every value outside that interval.

The error spectrum applies a rectangular window and zero-pads to the next power of two, with a minimum FFT length of one. It reports one-sided peak amplitude in dBFS with the engine's −200 dB floor. Coordinates are cycles per sample from DC to Nyquist for FFT lengths of two or greater. Multiply by the caller's sample rate to show Hz.

The statistical model uses error power Δ²/12 for uncorrelated undithered rounding and Δ²/4 with non-subtractive TPDF away from the clipping rails. For a full-scale sine the undithered model gives 6.02·bits + 1.76 dB. TPDF lowers the modeled SNR by 10·log₁₀(3) ≈ 4.77 dB. The 8-, 12- and 16-bit tests use a 997.3 Hz tone with symmetric peak `1 − Δ`, the largest magnitude representable at both polarities, and a tolerance of 0.5 dB. A separate unit-peak 8-bit test uses 49.11890721 dB as the reference. That value comes from integrating the squared error over 100,000 equally spaced midpoint phases, clamping rounded code values to [−128, 127], and comparing with sine power 128²/2 in code units.

## E05 · Lossless Compression

The educational stream encodes one signed PCM channel. Each block predicts from the preceding 0–4 samples within the block. The predictors are zero, a constant extrapolated from one sample, and polynomial extrapolations of degrees 1, 2 and 3. Equivalently the residual is the corresponding order of the backward difference, with order 0 retaining the sample. The first `order` samples are stored as signed warmups. A candidate order requires at least one residual.

The Rice coder folds signed residual `e` to `u = 2e` for nonnegative values and `u = −2e−1` for negative values. At parameter `k`, it emits `floor(u/2^k)` zero bits, a one bit, then the `k`-bit remainder. The encoder minimizes warmup plus residual bits across eligible orders and all parameters from 0 to 35. Ties prefer the lower order and the lower parameter. For 32-bit PCM the fourth difference has magnitude below 2^35 and its folded code is below 2^36. The arithmetic stays within exact JavaScript integer precision and the wire format accommodates the entire 1–32-bit signed PCM range.

The stream is packed most-significant bit first.

| Field | Width in bits |
| --- | ---: |
| PCM bit depth, sample count, nominal block size | 8 + 32 + 16 |
| Each block's predictor order and Rice parameter | 3 + 6 |
| Signed two's-complement warmups | order × PCM bit depth |
| Each residual | floor(u/2^k) + 1 + k |
| Terminal zero padding | 0–7 |

`totalBits` includes the stream header and final padding and equals eight times the encoded byte length. Per-block totals cover the order, parameter, warmups and residuals. The final block length follows from the sample count. For each order, the teaching view can show the empirical Shannon entropy `−Σ p(e) log₂ p(e)` of that block's signed residuals. This is bits per residual sample, excluding warmups and headers. The format has no checksum or raw PCM fallback, so it can expand some inputs. Its format and compression results are specific to the teaching codec.

Real FLAC reports use `decodeFlac(bytes, { stats: true })`. Frame statistics cover the encoded data after container metadata and include the frame header and CRC. Channel assignment codes 0–7 use independent channels, 8 uses left/side, 9 uses side/right, and 10 uses mid/side. Subframe order follows the coded channels. Rice partition order `p` represents 2^p residual partitions for fixed and LPC subframes. Constant and verbatim subframes have no predictor or Rice order.

The four independent media fixtures cover 15 audio frames across mono 16-bit and stereo 24- and 32-bit FLAC. The unit test compares packet offsets, sizes and block sizes to FFprobe 7.0.2 output, including the final short blocks. It checks the byte total after metadata and compares decoded PCM with stats enabled and disabled. A hand-packed FLAC frame exercises the four subframe types, wasted bits, partition order, and CRC failure.

```sh
for file in fixtures/media/*.flac; do
  ffprobe -v error -threads 1 -select_streams a:0 -show_frames \
    -show_entries frame=nb_samples,pkt_pos,pkt_size -of compact "$file"
done
```

## E10 · Stereo Space

Use `M = (L+R)/2` and `S = (L−R)/2`, with inverse `L = M+S` and `R = M−S`. Float64 preserves exact round trips for normalized signed 32-bit PCM grid values. Arbitrary floating-point inputs are subject to rounding. The vectorscope uses the energy-preserving rotation `(x, y) = (√2·S, √2·M)`, so identical channels plot vertically and inverted channels plot horizontally. For multiple display points it includes the first and last frames and selects frames at evenly spaced indices rounded down. For one display point it selects the first frame.

Pearson r subtracts each channel's local mean. Half-open ranges use frame indices. The running result at frame `i` uses the preceding `window−1` frames and frame `i`. It combines centered moments across adjacent blocks in linear time with scratch storage proportional to the window size. Constant channels have undefined correlation, as do windows with fewer than two samples.

Let `u = (p+1)/2`. The linear pan uses gains `(1−u, u)`, so they sum to one. Constant power uses `(cos(πu/2), sin(πu/2))`, so their squares sum to one. The −4.5 dB law takes the geometric mean of corresponding gains from the two laws. At center that gives 2^(−3/4), or about −4.515 dB per channel.

The mono fold is `M`. Its compatibility level is `10 log₁₀(Σ M² / Σ(L² + R²))`. The stereo reference is the sum of the channel powers. Identical channels give −3.0103 dB relative to that reference, and exact cancellation gives −∞ dB for nonzero stereo energy. Silence has an undefined ratio. These are signal-space measurements.
