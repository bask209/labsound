# Mastering Studio methods

The offline render starts from equal-length Float32 stereo PCM at its native rate. Each stage resets its state at the first frame, retains the frame count and writes Float32 PCM. Filters and envelopes calculate in double precision. A constant gain of `g` dB multiplies both channels by `10^(g/20)`. Above-full-scale values remain available to later stages and to analysis. Experimental playback can use the rendered PCM and its ordered processing records. Pure and Scientific playback use their own source paths.

## RBJ equalizers

Let `A = 10^(gainDb/40)`, `w = 2*pi*f0/Fs`, `c = cos(w)` and `s = sin(w)`. The cutoff or center frequency `f0` lies strictly between DC and Nyquist. Peaking uses `alpha = s/(2*Q)` with positive `Q`. The unnormalized numerator and denominator are

```text
b = [1 + alpha*A,   -2*c, 1 - alpha*A]
a = [1 + alpha/A,   -2*c, 1 - alpha/A]
```

Shelves use slope parameter `S` with positive damping, `alpha = (s/2) * sqrt((A + 1/A)*(1/S - 1) + 2)` and `t = 2*sqrt(A)*alpha`. With `p = A + 1` and `m = A - 1`, the low-shelf coefficients are

```text
b = [A*(p - m*c + t),  2*A*(m - p*c), A*(p - m*c - t)]
a = [   p + m*c + t,  -2*(m + p*c),      p + m*c - t]
```

The high-shelf coefficients are

```text
b = [A*(p + m*c + t), -2*A*(m + p*c), A*(p + m*c - t)]
a = [   p - m*c + t,   2*(m - p*c),      p - m*c - t]
```

Divide all coefficients by `a[0]` and apply the resulting biquad in transposed direct form II with independent zeroed state per channel. Peaking gives the configured gain at `f0` and unity at DC and Nyquist. At `f0` the shelves give half the configured dB gain. The low shelf reaches the full gain at DC and unity at Nyquist. The high shelf reaches unity at DC and full gain at Nyquist. [Robert Bristow-Johnson, Audio EQ Cookbook](https://www.w3.org/TR/audio-eq-cookbook/)

## Linked feed-forward compressor

Peak mode uses the larger absolute sample across the two channels. RMS mode uses the larger of the two channel RMS levels over a trailing rectangular window. The window defaults to 10 ms, rounds to frames with a minimum of one, and counts the missing startup samples as zero. Each channel uses a Neumaier-compensated sum of squared samples, adding incoming power and subtracting expired power separately to retain quiet samples as louder ones leave the window. Both detectors read the input to the stage. The same gain is applied to both channels.

Let `x` be the detector level in dBFS minus threshold, `R >= 1` the finite ratio, and `K >= 0` the knee width in dB. The target gain reduction is

```text
0                               if x <= -K/2
(1/R - 1) * (x + K/2)^2 / (2*K) within the knee
(1/R - 1) * x                   if x >=  K/2
```

For a zero-width knee, the middle region is empty. Starting at 0 dB, the gain-reduction state moves toward the target by `1 - exp(-1/(Fs*tau))` of the remaining difference each frame, where `tau` is the attack time in seconds when more reduction is needed and the release time otherwise. Zero time applies the target immediately. A sustained step reaches 63.2% of its total gain change after one time constant. An RMS step also includes the detector window's response. Makeup gain is added in dB after smoothing.

## Aligned true-peak limiter

The look-ahead detector checks the original samples and fractional phases of a Kaiser-windowed sinc, matching the LabSound loudness estimator at 8× below 96 kHz and 4× at higher rates. One gain is shared between channels. The maximum in a forward window gives a gain cap for each frame. A trailing average of those caps uses the same window length, preserving the cap at the current frame while smoothing the onset. The gain follows decreases in the averaged cap immediately and releases toward increases with a one-pole envelope in linear amplitude. Look-ahead is expressed in native frames and introduces zero output shift.

The original samples drive the detector, so applying varying gain can change interpolation peaks. The limiter meters the rendered Float32 PCM with the existing loudness estimator. If the result exceeds the ceiling, it applies a uniform correction with a rounding margin and records the correction in dB. The ceiling applies to this estimator at the limiter's output and depends on its reconstruction filter. Subsequent EQ, gain, resampling or mixing can change the true peak. [LabSound loudness methods](methods.md)

## Clipping and gain staging

For a linear clipping threshold `T` and magnitude `u`, hard clipping outputs `min(u,T)`. Soft clipping is linear through `T/2`, follows `u - (u - T/2)^2/(2*T)` through `3*T/2`, then saturates at `T`. Both recover the original sign. The clipper's affected-sample count includes each sample strictly past the curve onset. Clipping shapes sample values and can still produce intersample peaks.

Gain staging reports BS.1770 integrated LUFS, LRA, true peak and the sample peak-to-RMS crest factor before and after the chain. PLR is true peak in dBTP minus integrated loudness in LUFS. Unavailable gated measurements remain null. The clipped-sample count reports sample magnitudes above digital full scale. A sample at ±1 alone does not establish a prior overload, and the count cannot reveal historical clipping baked into the source.

Compare different masters with the same source excerpt. For an optional level-matched listen, the loudness reports can inform a separate fixed gain with headroom. A difference between different masters cannot isolate a codec effect. [LabSound loudness methods](methods.md)

## Validation

The unit tests check DC, center and Nyquist EQ responses against closed-form gains, RMS compression against a quadratic knee and slope, and peak compression against known level steps. A quarter-rate sine supplies a continuous-amplitude reference for intersample peaks. Stress cases exercise both interpolation factors and meter the limiter output against the requested ceilings. Independent sample values cover both clipping curves, ordered rendering, and bit-identical bypass. An analytic 1 kHz stereo reference checks the gain-staging report.
