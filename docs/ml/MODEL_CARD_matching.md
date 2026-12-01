# Matching and confidence v1

`labsound.match@1` assesses whether two excerpts contain a corresponding recording
and can flag evidence of changed mastering. The deterministic native-rate
xcorr engine still decides alignment. Its lag, polarity and gain workflow
remain authoritative. The model provides a separate advisory identity
probability, coarse hypotheses with scores, and a possible-mastering flag.
It grants no formal ABX eligibility.

## Data and methods

Eight CC0 LabSound catalog recordings and nine locally audited excerpts
(CC0, public domain, or CC BY 3.0) are split by original source
into 8 train, 4 validation and 5 holdout. Related Figaro excerpts stay together
and are excluded as pair negatives. The manifest records IDs, provenance,
checksums, licenses and excerpt locations. Matching examples include FFmpeg
MP3, AAC, Opus and Vorbis at three bitrates each, ±12 dB and clipping, trims,
polarity, SRC, noise, EQ, compression, limiting, channel swaps and 500 ppm drift.
Different recordings of piano, guitar and jazz supply same-kind negatives.
Unrelated recordings, looped quarters and silence supplement them.
The identical periodic pair has known source identity and ambiguous timing.

The first four seconds of mono or stereo 44.1/48 kHz PCM are reduced to an
8 kHz mid signal using fractional box averaging. Global normalized FFT xcorr
proposes the top three local peaks within ±0.5 s. Four independently searched
segments provide lag agreement and correlation. The spectral features use
24 shared-overlap 512-sample Hann frames, 16 log-mel summary bins, 12 chroma
classes, two-peak landmark hashes and three cross-spectral coherence bands.
Quarter-overlap energy offsets are unweighted dB RMS proxies. BS.1770 remains
the method for listening gain.

Fit logistic regression and histogram gradient boosting for each output.
Select by validation log loss with a one-dimensional logistic calibrator fitted
on validation. Candidate training labels use ground-truth error ≤125 μs.
Identity accepts at ≥0.8, rejects at ≤0.2 and abstains in between. A top/second
peak ratio below 1.05, a search-boundary peak, silence, or inconsistent segment
lags at peak correlation ≥0.35 also cause abstention. Mastering flags use
≥0.8 and a high-confidence, unambiguous identity result. Both deployed
feature extraction and scoring run entirely on the device.
[Evaluation, split IDs and lineage](evaluation-matching.json)

## Holdout results

| Method | Precision | Recall | False-match rate | Abstention |
| --- | ---: | ---: | ---: | ---: |
| Native xcorr and existing thresholds | 100% | 92.17% | 0/30 | 8.97% |
| Calibrated gradient boosting and ambiguity gates | 100% | 91.30% | 0/30 | 25.52% |

The test set is 145 pairs, with 115 positives. Abstentions count as misses in
recall. Source-cluster bootstrap 95% intervals for recall are 91.30–93.91%
for xcorr and 91.30–91.30% for ML, and for abstention are 7.59–10.34% and
24.14–26.90% respectively. Degenerate 100% precision and 0% false-match
intervals describe the observed clusters. They cannot bound the error rate
on unseen recordings. For 110 constant-lag pairs, native median/P95 error
was 0.000030/0.0414 ms versus 0/0.0688 ms with either coarse ranking.
All three achieved 95.45% within 125 μs. The deterministic proposal order is
therefore retained. The current xcorr status remains the decision source.

Across 140 test pairs with measurable inputs, identity ECE was 0.0067 versus
0.0624 for the uncalibrated xcorr confidence and 0.0106 for the xcorr-only
feature ablation. Reliability bins and Brier scores are in the evaluation.
The mastering classifier on the 110 known constant-lag positives had 78.95%
precision (95% cluster interval 72.22–88.24%) and 65.22% recall (56.52–73.91%)
at the 0.8 threshold, before the runtime identity and ambiguity gates.
Selected weights for all three classifiers occupy 25,599 bytes uncompressed.
The training/evaluation command took 66.85 s. Warm synthetic browser PCM
inference was 37.8 ms median end-to-end and 1.12 μs for one evaluator call.
[Browser benchmark](browser-benchmark.json)

## Limitations / Límites

The source cohort is small, the positive prior is artificial, and one FFmpeg
build supplied the encoders. A model probability describes this evaluation
domain. Similar instruments, drifting tempo, strong compression, edits,
clock differences and repeated material can cause errors. Mid-channel analysis
can lose stereo-only evidence and cannot detect a channel swap by itself.
A low mastering score does not establish identical masters. Unsupported rates,
layouts and short PCM return the out-of-distribution flag. Quiet and ambiguous
inputs abstain. This gate is limited to known input conditions.

La muestra de grabaciones es reducida y la proporción de pares relacionados es
artificial. La probabilidad solo se calibró para estas condiciones. Los pasajes
repetidos, la deriva, las ediciones y el contenido estéreo pueden confundir la
comparación. Una puntuación baja de masterización no demuestra que las
versiones procedan del mismo máster. La alineación y la ganancia se calculan
con los métodos deterministas.
