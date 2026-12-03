# DSD World engine

The engine reads native one-bit audio from DSF and uncompressed DSDIFF (DFF) at 2.8224, 5.6448, 11.2896 and 22.5792 MHz. DSF stores blocks for each channel in turn and normally puts the first sample in the least significant bit. The DSF bit-order field also permits the MSB-first form. DFF interleaves one byte per channel and puts the first sample in the most significant bit. The parsers preserve file channel order, report the metadata offset when present, and exclude DSF block padding and DFF chunk padding from the sample count. They retain the original input bytes and unpack only the requested interval. DST-compressed DFF and the 48 kHz-family DSD rates are unsupported. Metadata text and art are outside the parser API.

The analysis functions operate on one channel at a time. Density is the fraction of `1` bits in a window. A density of 50% corresponds to zero mean amplitude under the bipolar mapping `0 → −1`, `1 → +1`. The raw spectrum applies this mapping, then uses a Hann window and a one-sided amplitude spectrum corrected for coherent gain. Its reference is a peak amplitude of 1.0, yielding 0 dB for a bin-centred full-scale sine. DC and Nyquist receive no factor of two. The floor is −200 dB. The result is amplitude per bin and depends on FFT size. It shows the ultrasonic noise in the native stream before filtering.

## Educational delta-sigma models

Both models use error feedback and produce a single 0 or 1 at each step. With bipolar output `y`, quantizer input `v`, and error `e = y − v`, the first-order model uses `v[n] = x[n] − e[n−1]`. Its noise transfer function is `1 − z⁻¹`. The second-order model uses feedback `F(z) = (−0.5 z⁻¹ + 0.4375 z⁻²)/(1 − 0.75 z⁻¹)²`, giving `NTF(z) = 1 + F(z) = (1 − z⁻¹)²/(1 − 0.75 z⁻¹)²`. The signal transfer function is unity in both models. These are teaching models for density and noise shaping. The second-order model drives the example files.

For either model, the error stays within ±1 when the quantizer input stays within ±2. The first-order feedback has absolute impulse sum 1. The second-order feedback impulse response is `(n − 7)(0.75)^(n−2)/16` for `n ≥ 1`, with absolute sum `1 + 2(0.75)^5`. Starting from zero state, `|x| ≤ 0.5` therefore bounds `|v|` by 1.5 and 1.97461, respectively, and preserves the error bound at each step. The batch function linearly interpolates between inputs at the specified oversampling ratio and holds the last input for its final interval.

## Filtered PCM conversion

The converter uses unity-DC-gain, Kaiser-windowed sinc FIR stages with β = 14.5. Cutoffs below are in cycles per input sample unless given in Hz.

| Stage | Taps | Cutoff | Downsampling factor |
| --- | ---: | ---: | ---: |
| First anti-alias filter | 321 | 3/64 | 8 |
| Intermediate anti-alias filter, applied 0–3 times until 352.8 kHz | 85 | 3/16 | 2 per application |
| Audio low-pass at 352.8 kHz | 371 | 25 kHz | 1, 2 or 4 |

The final rate is 352.8, 176.4 or 88.2 kHz. The FIR stages are centred in time. At either source edge the converter reflects the samples to fill the filter window. A centred triangular smoothing filter, formed by convolving two boxcars of `2 × floor(targetRate / 10) + 1` frames, estimates the low-frequency component to subtract. This removes DC and keeps the passband from 20 Hz to 20 kHz within 0.1 dB of unity before gain. The converter operates in blocks of at most 2,048 output frames with bounded source reads and returns one `Float32Array` per channel and requested range.

This engine defines **0 dB DSD as 50% bipolar modulation**. A sine with mean amplitude ranging from −0.5 to +0.5 thus varies between 25% and 75% pulse density. After filtering, the converter applies a fixed gain of `2 × 10^(−headroomDb/20)`. With the default `headroomDb = 12`, a 0 dB DSD sine maps to approximately −12 dBFS PCM peak in the passband. The function rejects output exceeding −1 dBFS sample peak. Hardware and intersample peaks are outside this sample-peak check. Browser playback should consume filtered PCM only. DoP carries packed DSD inside PCM frames for compatible hardware and requires a separate output path. Native DSD and DoP playback are outside this engine.

## Validation

An independent SciPy 1.16.3 calculation reconstructed all three kernels with `scipy.signal.firwin`. The largest absolute coefficient difference was below `2 × 10⁻¹⁵`. Using `freqz`, folding frequencies at each decimator, and applying the closed-form triangular-filter subtraction gave a maximum absolute passband error of **0.04123 dB** across all 12 rate pairs on a 1 Hz grid from 20 Hz to 20 kHz. The highest stopband peak was **−140.91 dB** on a 20 Hz grid from 30 kHz to native Nyquist. This band includes all frequencies above target Nyquist. These are sampled steady-state response measurements. The reflected-edge samples are subject to boundary transients.

The phase 3 review reproduced both bounds with SciPy 1.16.3 and kept the filter coefficients and gain unchanged. Parser tests cover chunk ordering, channel block tails, empty streams, DFF alignment padding and truncated ID3 data. The Lab checks cancellation before parsing and enforces its memory budget before hashing. The conversion worker also checks the requested PCM allocation before it creates channel buffers.

The DSD64 1 kHz file uses 25% bipolar modulation, for an expected PCM peak of 0.12559432 at default gain. The central half second yielded these results against the analytic sine. The 20 Hz–20 kHz SNR includes distortion and amplitude or phase error relative to that reference.

| PCM rate | Frequency | Peak amplitude | In-band SNR |
| --- | ---: | ---: | ---: |
| 88.2 kHz | 999.99968 Hz | 0.12558858 | 54.81 dB |
| 176.4 kHz | 999.99965 Hz | 0.12558859 | 54.81 dB |
| 352.8 kHz | 999.99962 Hz | 0.12558859 | 54.81 dB |

For each output rate, DSD64 square waves at 30,025.53, 35,280 and 117,600 Hz measured **−160.27, −150.66 and −166.71 dB** residual RMS, respectively, in the central half second relative to the original bipolar RMS at the same gain. The raw sine file showed a 40.56 dB rise in mean bin power from 5–20 kHz to 200–500 kHz. A constant-bit DSD512 source verifies DC rejection and bounded reads. The DSF and DFF files match across every bit of every channel. An independent FFmpeg decode also agrees sample for sample after the first 16 frames, where FFmpeg initializes the two bit-order histories differently.

Regenerate the CC0 piano excerpt and analytic sine with Node 24 and FFmpeg 7.0.2. The manifest records the generator settings, source attribution and checksums. The four media files total 3,538,008 bytes. FFmpeg supplies the piano PCM and independently decodes the fixtures. The educational model generates both bitstreams. [Fixture manifest](../../public/audio/dsd/manifest.json)

```sh
node --experimental-transform-types scripts/build-dsd-fixtures.mjs
npx vitest run --configLoader native --no-cache --maxWorkers 4 tests/unit/dsd-parsers.test.ts tests/unit/dsd-dsp.test.ts
```
