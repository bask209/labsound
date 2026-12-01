# Lossless provenance v1

`labsound.provenance@1` inspects decoded lossless PCM for clues consistent
with a prior lossy encode. The analyzer returns measured evidence, an
inconclusive reason when applicable, and a conservative category. A
lossless container can preserve samples produced by earlier lossy encoding.
A spectral cutoff can also arise from recording, mix, EQ, or sample-rate
conversion. The model cannot reconstruct file history.

## Data

The source-disjoint split has 8 training, 4 validation and 5 test sources,
using 8 CC0 catalog masters and 9 locally audited references. Related Figaro
entries remain in training. Labels identify whether the experiment applied
an additional lossy encode. The catalog masters have known lineage. The full
history of locally collected reference recordings may be unknown.

FFmpeg 7.0.2 encoded MP3, AAC, Opus and Vorbis at three bitrates each and
decoded them back to PCM. Opus examples use 48 kHz. Some inputs were
low-passed before encoding. Lossless controls include original PCM, four
steep low-pass frequencies, gradual old-style roll-off, band-limited SRC
from 16/22.05/32 kHz and zero-order-hold SRC with audible spectral images.
Both groups were written and decoded as real 16- or 24-bit FLAC, with
rounded, dithered and zero-padded 16-in-24 sample representations.
The evaluation JSON includes original-source hashes, attribution, split,
preprocessing and results per transformation.
[Evaluation JSON](evaluation-provenance.json)

## Measurements and release

Analyze the first four seconds of native 44.1 or 48 kHz mono or stereo PCM,
using exact integer codes for resolution. Take 128 uniformly spaced
2,048-sample periodic Hann spectra. Average channel powers and report
0.5 kHz band powers above 12 kHz. The spectral features measure 95% and
99.9% rolloff, local band drops and holes, high-band low-percentile
power, relative power and flatness. The cutoff estimate combines
per-frame drops across two neighboring 1 kHz bands, and its range
uses the frame 10th to 90th percentiles expanded by half of a band.
It describes variation across the excerpt. A second pair of features uses
125 Hz bins to measure sharp drops across 250 Hz bands and how often the
location of a narrow drop stays within 250 Hz of its median.

A second-difference energy envelope measures activity at common transform
periods of 120, 576, 960, 1024 and 1152 samples. Spectral reflection scores
measure image-like power near earlier Nyquist frequencies. Effective bits
report the number of code planes above any all-zero low planes. The LSB
feature reports the fraction of integer samples whose least significant
bit is set. These measures can also reflect editing, dither and SRC.

Logistic regression and histogram gradient boosting are fitted on the
training sources. Validation log loss after logistic calibration selects
the approach. Release checks require at least eight calls and at least
75% predictive value per category on both splits. Displaying probability
also requires both categories to pass and equal-width five-bin ECE of
at most 0.10 on each independent split. The decision boundaries are 0.20
and 0.80. An excerpt needs usable signal in at least 65% of frames and
native 16- or 24-bit codes. A result also abstains if more than two
features fall beyond the training 1st–99th percentile envelope expanded
by half its width. This is a limited distribution check on the measured
features.

## Holdout results

The holdout contains 260 FLACs from five source recordings, including 140
known transcodes and 120 lossless controls. A cutoff-only heuristic compares
band edges between 14 and 20 kHz and flags median drops of at least 18 dB.

| Method | Positive precision | Positive recall | False positives | Abstention |
| --- | ---: | ---: | ---: | ---: |
| Cutoff-only heuristic | 78.79% | 18.57% | 7/120 | 0% |
| Calibrated gradient boosting with score gates | 78.31% | 46.43% | 18/120 | 46.54% |

Source-cluster bootstrap 95% intervals for the ML classifier are
63.63–98.28% precision, 22.14–72.14% recall, 0.83–37.50% false-positive
rate and 22.69–70.38% abstention. Among the 18 false positives, 10 came
from the 40 low-passed controls and 5 from the 30 band-limited SRC controls.
The cutoff-only rule called fewer positives and missed substantially more
known transcodes. Both learned categories meet the release gate. The
holdout predictive value for the low-score category was 78.57% (95%
cluster interval 63.62–100%). Test ECE was 0.1328 and validation ECE was
0.0305. The app withholds probability for these weights.

Adding the narrower spectral features reduced validation log loss from
0.3980 to 0.3176. The holdout sources were reused to evaluate the refinement
after the initial evaluation. Neither the fitting nor the validation
selection used those sources.

The model occupies 17,128 bytes. Training and evaluation took 124.07 s
including preprocessing, with peak reported RSS of 248,784 KiB. Warm
Chromium inference took 16.8 ms median end-to-end and 2.44 μs per
standalone evaluator call.
[Browser benchmark](browser-benchmark.json)

## Limitations / Límites

The corpus is small, includes procedural material and uses one FFmpeg
release. A natural bandwidth limit, a single spectral hole, a low bit-depth
estimate or unexplained periodicity can have multiple causes. High-rate
lossy codecs and lossy audio followed by restoration can be hard to detect.
A no-evidence outcome concerns the sampled excerpt and features. It does
not establish an untouched source. Real-world positive prevalence and
unknown recording histories can change predictive value. The engine and
visual evidence operate on-device.

El análisis busca indicios compatibles con una codificación con pérdida
anterior en los primeros cuatro segundos. Un corte espectral también puede
provenir de la grabación, de un filtro o de la conversión de frecuencia de
muestreo. La falta de indicios no demuestra que la fuente sea original.
El conjunto de evaluación es reducido y usa una sola versión de FFmpeg.
Los resultados solo describen las condiciones evaluadas. El análisis se
realiza en el dispositivo.
