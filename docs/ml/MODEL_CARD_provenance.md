# Lossless provenance v2

`labsound.provenance@2` evaluates prior lossy-encoding clues in native 16- and
24-bit integer PCM at 44.1 or 48 kHz, mono or stereo. It takes up to seven
non-overlapping four-second intervals, spaced evenly from the start to the end
of the recording. A single interval is centered. Each interval uses spectral
rolloff and temporal artifacts, effective bit depth and LSB activity. Weak
signal or more than two features outside training bounds trigger interval
abstention. The 16,565-byte CPU-trained histogram gradient-boosting model uses
interval thresholds of 0.18 and 0.88. The file verdict requires support from
at least 60% of intervals and at least two when two or more exist. An opposite
verdict in any sampled interval makes the file inconclusive.

The Lab shows the evidence score, cutoff estimate and status by interval, and
plots measured high-band evidence for one representative interval. The JSON
export includes the interval results. Scores are on a 0–1 scale. The full
encoding history remains unknown, including for a low-scoring file.

## Recording rights / Derechos de las grabaciones

> **EN** — Training used the Suk quartet, the Arturo de Nava tango and Scarlatti K.10. Validation used the BWV 1001 violin recording and the Clark recording. For provenance, validation also informed calibration and model selection. All five recordings are on hold for public redistribution. These model files contain numerical parameters learned from audio measurements. Permission to distribute the model files conveys no permission to use or redistribute the recordings. Worldwide clearance for all development recordings and uses has not been established. See the source ledger for credits, licence claims and unresolved rights.

> **ES** — El entrenamiento utilizó el cuarteto de Suk, el tango de Arturo de Nava y la sonata K.10 de Scarlatti. La validación utilizó la grabación de violín de la BWV 1001 y la grabación de Clark. En el modelo de procedencia, la validación también sirvió para calibrar el modelo y seleccionar su familia. La redistribución pública de las cinco grabaciones sigue en suspenso. Estos archivos de modelo contienen parámetros numéricos aprendidos a partir de mediciones de audio. El permiso para distribuir los modelos no otorga permiso para usar ni redistribuir las grabaciones. No se ha acreditado la autorización mundial para todas las grabaciones y todos los usos durante el desarrollo. El registro de fuentes detalla los créditos, las licencias declaradas y los derechos pendientes de aclaración.

[Source ledger / Registro de fuentes](../../scripts/library/sources.json) · [Development splits / Particiones de desarrollo](DEVELOPMENT_SPLITS.md) · [A8 rights findings / Revisión de derechos de A8](../review/ASTRA_A8.md#high--training-permissions-and-label-quality)

## Development data and validation

The [source/session split](DEVELOPMENT_SPLITS.md) includes the 1907 historical
tango transfer in training and the 1913 historical vocal transfer in validation.
Controls include EQ, four cutoffs, a reproducible spectral noise-reduction and
restoration-style recipe, 44.1 kHz conversion, and round-trip 16, 22.05 and
32 kHz conversion with polyphase and sample-hold filters. Positive variants
use FFmpeg 7.0.2 with LAME MP3, native AAC, libopus and libvorbis across three
bitrates each, plus 44.1 kHz and pre-EQ transcodes. The browser package
`wasm-media-encoders` was exercised through Node for MP3 and Vorbis.
Both labels were repacked through FLAC with rounded, expanded or dithered
integer codes. Training used 1,645 usable intervals and validation 630.

210 validation files consist of 126 known transcodes and 84 controls. Values
are percentages with 95% session-bootstrap intervals. Recall includes
abstentions as misses and the control false-positive rate uses all controls.

| Method | Precision | Recall | Control false-positive rate | Abstention |
| --- | ---: | ---: | ---: | ---: |
| Shipped v1 | 79.59 [70.33, 92.86] | 61.90 [30.14, 88.89] | 23.81 [4.76, 45.24] | 42.38 [16.67, 71.43] |
| V2 | 93.85 [83.67, 100] | 48.41 [20.63, 76.19] | 4.76 [0, 14.29] | 53.33 [26.19, 80.95] |

V2 made four false positive calls, all on filtered or resampled variants of
`synth-pulse`, versus 20 for shipped v1. The higher precision comes with
17 fewer positive detections and more abstention. The small number of
sessions and the use of validation to choose the estimator family limit
generalization. These variants approximate restoration and sample-rate
conversion. Historical transfer chains and encoder versions remain sparsely
represented. Uniformly spaced intervals can miss short changes, and natural
band limits or processing can mimic codec artifacts.
[Per-source calls and interval scores](evaluation-provenance-v2.json)

See the [development reproduction instructions](../../ml/README.md).

## V1 numbers cited by the external review

The archived [v1 evaluation](evaluation-provenance.json) records the shipped
categories under `test.ml`. Among 260 variants from five sources it reported
65 detections of 140 transcodes (46.43% recall), 65 of 83 positive calls
(78.31% precision), 18 false positives in 120 lossless controls (15.00%),
and 121 abstentions (46.54%). Its probability release was disabled. The
old holdout was evaluated again after a feature refinement and therefore
provides historical development evidence.

## Current limitations

The [completed sealed evaluation](SEALED_EVALUATION.md) used held-out recordings
and sessions. The sealed Allemande violinist may also play on the BWV 1001
validation recording, so performer independence remains unresolved.

## Límites actuales de v2

El análisis admite PCM entero nativo de 16 o 24 bits, mono o estéreo, a 44,1
o 48 kHz. Examina hasta siete intervalos de cuatro segundos y puede pasar por
alto cambios breves. La señal débil y los datos fuera de los límites de
entrenamiento pueden causar abstención. Un límite natural de banda, la
restauración o la conversión de frecuencia de muestreo pueden imitar
artefactos de codificación con pérdida.

«No concluyente» significa que el modelo se abstiene. Una puntuación baja
indica ausencia de indicios en los intervalos examinados. La historia de
codificación del archivo sigue siendo desconocida y el modelo no certifica
que sea un máster. El número reducido de sesiones y la escasa representación
de cadenas de transferencia históricas y versiones de codificadores limitan
la generalización.

La [evaluación sellada concluida](SEALED_EVALUATION.md) utilizó grabaciones y
sesiones reservadas. Es posible que el violinista de la Allemande sellada también
toque en la grabación de validación de la BWV 1001. La independencia de los
intérpretes sigue sin resolverse.

## Archived v1 model card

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
