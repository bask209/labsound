# Matching and confidence v2

`labsound.align.recording@2` searches both inputs across their full duration.
It reads native PCM in bounded slices, integrates down to 8 kHz, and searches
fingerprints built from eight spectral bands every 20 ms. Up to 32 distributed
anchors per input propose offsets in both directions. Normalized FFT
cross-correlation checks each proposal locally, then refines supported matches
at the reference rate using Kaiser resampling for rate differences. Mono uses
its single channel and stereo uses (L + R) / 2. Positive lag means
`candidate[t + lag] ≈ reference[t]`. Local sub-sample estimates and the
rounded playback offset are retained in the analysis and export.

The matcher compares offsets across segments. Competing offsets over the same
reference region trigger ambiguous status. Distinct regions with competing
offsets trigger edited status. A median pairwise-slope fit reports drift in ppm
when at least four points span three seconds and the accumulated drift clears
the residual-noise threshold. Its displayed uncertainty is a residual-based
estimate. Drift and edits block constant-offset playback. Level and spectral
differences are clues about the pair and can arise from gain, polarity or a
codec. Even high correlation leaves master identity unknown.

The 339-byte `labsound.match.confidence@2` logistic model is advisory. It learns
from correlation, agreement, segment count, span and uncertainty. A stable
result gets a confidence score and the model abstains below 0.80. DSP alone
sets offset, playback eligibility and gain. Training used 234 generated cases
from the [development source/session split](DEVELOPMENT_SPLITS.md).

## Recording rights

> Training used the Suk quartet, the Arturo de Nava tango and Scarlatti K.10. Validation used the BWV 1001 violin recording and the Clark recording. For provenance, validation also informed calibration and model selection. All five recordings are on hold for public redistribution. These model files contain numerical parameters learned from audio measurements. Permission to distribute the model files conveys no permission to use or redistribute the recordings. Worldwide clearance for all development recordings and uses has not been established. See the source ledger for credits, licence claims and unresolved rights.

[Source ledger](../../scripts/library/sources.json) · [Development splits](DEVELOPMENT_SPLITS.md) · [A8 rights findings](../review/ASTRA_A8.md#high--training-permissions-and-label-quality)

## Development validation

108 pairs from six sessions, including 78 stable-offset positives and 30 cases
where a constant offset should be refused. An accepted offset counts as correct
within a predeclared ±0.125 ms. Values are percentages with 95% session-bootstrap
intervals. Precision divides correct offsets by accepted offsets. Recall divides
correct offsets by expected matches, counting abstentions as misses. The
abstention rate uses all pairs, and false acceptance uses all refusal cases.
The v1 ML row assesses the advisory model's first candidate, whose
decision gate was disabled in the shipped v1 Lab. The excerpt DSP row uses a
four-second comparison, and the Lab DSP row uses the full pair. Both use the
v1 search bound of ±0.5 seconds.

<div class="table-wrap table-wrap--scroll" role="region" tabindex="0" aria-label="Development validation">

| Method | Precision | Recall | Abstention | False acceptance on refusal cases |
| --- | ---: | ---: | ---: | ---: |
| v1 excerpt DSP | 72.92 [70.00, 75.00] | 44.87 [42.31, 46.15] | 19.44 [17.59, 21.30] | 43.33 [40.00, 50.00] |
| v1 Lab DSP | 81.40 [76.19, 85.71] | 44.87 [42.31, 46.15] | 11.11 [8.33, 13.89] | 26.67 [20.00, 33.33] |
| v1 ML advisory | 62.50 [51.72, 71.43] | 38.46 [38.46, 38.46] | 45.37 [36.11, 52.78] | 46.67 [40.00, 53.33] |
| v2 DSP | 100 [100, 100] | 98.72 [96.15, 100] | 23.15 [22.22, 25.00] | 0 [0, 0] |
| v2 with advisory threshold simulated | 100 [100, 100] | 98.72 [96.15, 100] | 23.15 [22.22, 25.00] | 0 [0, 0] |

</div>

V2 recovered 77/78 positive offsets, with one one-second piano excerpt
classified as ambiguous. It identified all six each of drift, an inserted
section, repeated sections, silence and different sources. Estimated drift on
the 500 ppm cases was 498.2–508.6 ppm. Accepted offsets had a 0.00040 ms 95th
percentile error. Offline reliability over all 108 pairs improved in Brier
score from 0.0823 to 0.0370 and worsened in ECE from 0.0663 to 0.0875. The advisory
threshold changed zero accepted cases, so the measured alignment gain came
from DSP. [Per-case metrics and reliability bins](evaluation-matching-v2.json)

The separate ten-minute benchmark uses a 48 kHz mono pair per validation
source, with three two-second excerpts distributed across each timeline.
V2 recovered the declared 7.375-second offset on all six pairs, with zero
abstentions. The v1 Lab FFT alone exceeded the 256 MiB default browser
analysis budget. The reference-rate v2 search pulled bounded PCM slices even with
an excerpt near the end. The benchmark covers long timelines with sparse
content. Long dense and multichannel audio still depend on available decoded
PCM and analysis memory. [Long validation and intervals](evaluation-matching-v2.json)

## V1 numbers cited by the external review

The archived [v1 evaluation](evaluation-matching.json) reports
`test.deterministic.recall = 106/115 = 92.17%` and
`test.ml.recall = 105/115 = 91.30%` over 145 pairs after abstentions count as
misses. Both had 100% precision. ECE was 0.0624 for deterministic scores and
0.0067 for ML among measurable pairs. The shipped v1 weights disable matching
and ranking decisions. The archive measured a first-four-second excerpt and
a limited lag search. Its rates address identity classification on that
older benchmark. The v2 benchmark requires correct offset recovery and refusal
on edits, repeated sections and drift.

## Current limitations

Near-periodic audio, sparse overlap, weak signal and competing matches can
cause abstention. The matching worker supports mono and stereo at 8–384 kHz.
Stereo channel order is unresolved by midpoint matching,
and antiphase stereo can cancel in the downmix. Native decoded PCM must fit on
the device even though the matcher streams slices to its worker. The
drift and edit checks have been validated for controlled single transforms.
Strong long-duration drift can split across coarse groups, and small or complex
edits may produce an insufficient or ambiguous result.

See the [development reproduction instructions](../../ml/README.md).

## Sealed evaluation

The [completed sealed evaluation](SEALED_EVALUATION.md) used four files from
three sessions and generated 72 pairs, including 52 expected matches. The
95% intervals use 1,000 session-bootstrap replicates. Recall counts abstentions
as misses. When all three sessions gave the same result, the interval reduces
to a single value.

<div class="table-wrap table-wrap--scroll" role="region" tabindex="0" aria-label="Sealed evaluation">

| Method | Precision | Recall | False-match rate | Abstention |
| --- | ---: | ---: | ---: | ---: |
| v2 DSP | 100% | 100% | 0% | 22.2% |
| v2 with advisory threshold | 100% | 98.1% [96.2–100] | 0% | 23.6% [22.2–25.0] |

</div>

The sealed material shares no recording or session with development. The
Allemande violinist may also play on the BWV 1001 validation recording, so
performer independence remains unresolved. The planned analysis without
Allemande retained two sessions and 34 pairs, including 26 expected matches.
V2 gave 100% precision, 100% recall and 23.5% abstention. The 0/8 false
matches in this subset cover only the remaining refusal conditions. No
unrelated-recording pairs remained. Three sessions give limited evidence about
error rates on other recordings.

## Archived v1 model card

`labsound.match@1` assesses whether two excerpts contain a corresponding recording
and can flag evidence of changed mastering. The deterministic native-rate
xcorr engine still decides alignment. Its lag, polarity and gain workflow
remain authoritative. The model provides a separate advisory identity
probability, coarse hypotheses with scores, and a possible-mastering flag.
It grants no formal ABX eligibility.

### Data and methods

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

### Holdout results

<div class="table-wrap table-wrap--scroll" role="region" tabindex="0" aria-label="Holdout results">

| Method | Precision | Recall | False-match rate | Abstention |
| --- | ---: | ---: | ---: | ---: |
| Native xcorr and existing thresholds | 100% | 92.17% | 0/30 | 8.97% |
| Calibrated gradient boosting and ambiguity gates | 100% | 91.30% | 0/30 | 25.52% |

</div>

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
inference was 36.9 ms median end-to-end and 1.08 μs for one evaluator call.
[Browser benchmark](browser-benchmark.json)

### Limitations

The source cohort is small, the positive prior is artificial, and one FFmpeg
build supplied the encoders. A model probability describes this evaluation
domain. Similar instruments, drifting tempo, strong compression, edits,
clock differences and repeated material can cause errors. Mid-channel analysis
can lose stereo-only evidence and cannot detect a channel swap by itself.
A low mastering score does not establish identical masters. Unsupported rates,
layouts and short PCM return the out-of-distribution flag. Quiet and ambiguous
inputs abstain. This gate is limited to known input conditions.
