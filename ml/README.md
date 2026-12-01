# Local ML training and evaluation

Run from the `wp/sol-ml` worktree root. Use Node 24, the installed dependencies,
FFmpeg 7.0.2, and the canonical fixture venv (NumPy 2.3.5, SciPy 1.16.3,
scikit-learn 1.7.2, SoundFile 0.13.1). Training uses one numeric thread and
one FFmpeg subprocess at a time. It writes models, metrics and small parity
fixtures. Temporary generated audio is removed when each run exits.

```sh
export PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
LABSOUND_REPO=/home/vicnas/labsound
LABSOUND_PYTHON="$LABSOUND_REPO/fixtures/.venv/bin/python"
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
