# Local ML training and evaluation

Run from a separate reproduction checkout with Node 24, the installed dependencies,
FFmpeg 7.0.2, and the canonical fixture venv (NumPy 2.3.5, SciPy 1.16.3,
scikit-learn 1.7.2, SoundFile 0.13.1). Training uses one numeric thread and
one FFmpeg subprocess at a time. The reproduction commands write models,
evaluation reports and small parity fixtures. Keep them out of the checkout
holding the frozen release. Temporary generated audio is removed when each run exits.

```sh
export PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
LABSOUND_REPO=/home/vicnas/labsound
LABSOUND_PYTHON="$LABSOUND_REPO/fixtures/.venv/bin/python"
```

## V2 recording models

Use authorized local originals under `real-v2/raw` and the committed manifests
for the [frozen development split](../docs/ml/DEVELOPMENT_SPLITS.md).
The loader checks IDs, availability and digests against both v2 evaluation
manifests before decoding and checks the bytes of every included input.
Xedone and rain stay excluded. Run the manifest regression tests without audio
or model fitting.

```sh
"$LABSOUND_PYTHON" -m unittest discover -s ml -p test_dev_sources.py -v
```

In the reproduction checkout, run matching first, then append its long validation
to the generated evaluation report. Run provenance with the same frozen inputs.

```sh
LABSOUND_RAW="$LABSOUND_REPO/fixtures/datasets/real-v2/raw"
"$LABSOUND_PYTHON" ml/train_recording_matching.py --raw "$LABSOUND_RAW"
"$LABSOUND_PYTHON" ml/train_recording_matching.py --raw "$LABSOUND_RAW" --long-only
"$LABSOUND_PYTHON" ml/train_recording_provenance.py --raw "$LABSOUND_RAW"
```

## V1 models and benchmark

The v1 matching trainer bundles its baseline with esbuild as a temporary Node
ESM entry. The dataset argument points to the v1 excerpts and audit manifest.

```sh
LABSOUND_REAL="$LABSOUND_REPO/fixtures/datasets/real"
"$LABSOUND_PYTHON" ml/train_matching.py --dataset "$LABSOUND_REAL"
"$LABSOUND_PYTHON" ml/train_provenance.py --dataset "$LABSOUND_REAL"
"$LABSOUND_PYTHON" ml/fixtures.py
npx vitest run --configLoader native --no-cache --maxWorkers 4 tests/unit/ml-matching.test.ts tests/unit/provenance.test.ts
```

The real dataset must already exist locally with its audit manifest and excerpt
FLACs. The scripts require the recorded split IDs. To reproduce the shipped
weights, use the exact source version identified by the SHA-256 values in the
evaluation JSON. Review licenses and provenance when adding sources. The
canonical dataset is local training material. Generated audio remains temporary.

The benchmark uses one headless Chromium process on an offline page with
locally bundled weights. Pass the installed headless shell explicitly.

```sh
GOMAXPROCS=1 node ml/benchmark.mjs \
  /home/vicnas/.cache/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-linux64/chrome-headless-shell \
  docs/ml/browser-benchmark.json
```

Matching took 66.85 s end-to-end on the recorded CPU, including 66.14 s
of pair preparation, feature extraction and native baseline evaluation.
[Detailed results](../docs/ml/evaluation-matching.json)

Provenance took 124.07 s end-to-end, including 123.71 s for transformations,
FLAC round trips and feature generation.
[Detailed results](../docs/ml/evaluation-provenance.json)

The parity fixtures use independent NumPy/SciPy DSP and sklearn probability
references. The tests fix an absolute tolerance of 1e-6 for finite feature
values, spectral probes and probabilities. Candidate lags are compared
on the exact 8 kHz grid.
