"""Train known-transcode provenance against source-disjoint lossless controls."""
import argparse
from io import BytesIO
import subprocess
import tempfile
from pathlib import Path
from time import perf_counter

import numpy as np
import soundfile as sf

from data import ROOT, RATE, SPLITS, codecs, convert, filter_low, load_sources
from models import SEED, bootstrap, classification, estimators, model_metrics, reliability, selected, write_json
from provenance import PROVENANCE_NAMES, provenance_features

LOW, HIGH = .2, .8
MAX_ECE = .10
MIN_CATEGORY_PRECISION = .75
MIN_CATEGORY_CALLS = 8
CUTOFF_NAMES = PROVENANCE_NAMES[:8]


def repack(pcm, rate, bits, mode, rng):
    """Use exact FLAC PCM behind both labels and retain native integer codes."""
    scale = 2**(bits-1)
    values = pcm.astype(float) * scale
    if mode == "expanded":
        quantum = 2**max(0, bits - 16)
        values = np.rint(values / quantum) * quantum
        upper = scale - quantum
    else:
        if mode == "dither":
            values += rng.random(pcm.shape) - rng.random(pcm.shape)
        values = np.rint(values)
        upper = scale - 1
    codes = values.clip(-scale, upper).astype(np.int32)
    with BytesIO() as flac:
        sf.write(flac, codes << (32 - bits), rate, format="FLAC", subtype=f"PCM_{bits}")
        flac.seek(0)
        stored, stored_rate = sf.read(flac, dtype="int32", always_2d=True)
    if stored_rate != rate:
        raise RuntimeError("Unexpected FLAC resampling")
    codes = stored >> (32 - bits)
    return (codes.astype(np.float32) / scale).astype(np.float32), codes


def control_variants(pcm, rate, old_source):
    yield "lossless-reference", pcm
    for edge in (11500, 15250, 18250, 19900):
        yield f"lowpass-{edge}", filter_low(pcm, rate, edge, 5)
    yield "old-style-slope", filter_low(pcm, rate, 7500, 1)
    for old_rate in (16000, 22050, 32000):
        source = convert(old_source, RATE, old_rate)
        yield f"bandlimited-src-{old_rate}", convert(source, old_rate, rate)[:len(pcm)]
        # A zero-order hold used as a deliberately poor SRC, with spectral images.
        ii = np.arange(len(pcm), dtype=np.int64) * old_rate // rate
        yield f"imaging-src-{old_rate}", source[ii.clip(max=len(source)-1)]


def collect(dataset, directory):
    rng = np.random.default_rng(SEED)
    manifest = []
    rows = []
    for split, source, pcm, lineage in load_sources(dataset):
        manifest.append(lineage)
        excerpt = pcm[:5*RATE] * .72
        for rate in (44100, 48000):
            native = convert(excerpt, RATE, rate) if rate != RATE else excerpt
            clean = [(n, x, 0) for n, x in control_variants(native, rate, excerpt)]
            lossy = [(n, x, 1) for n, x in codecs(native, rate, directory)]
            lowpass = filter_low(native, rate, 14500, 4)
            rates = ("mp3-128", "aac-128", "vorbis-112", "opus-96")
            lossy += [(f"lowpass+{n}", x, 1) for n, x in codecs(lowpass, rate, directory, only=rates)]
            for family in [clean, lossy]:
                assignments = rng.permutation(len(family))
                for i, (name, data, label) in enumerate(family):
                    bits, mode = [(16, "round"), (24, "round"), (24, "expanded"), (24, "dither")][assignments[i] % 4]
                    start, end = rate // 2, rate // 2 + 4 * rate
                    audio, codes = repack(data[start:end], rate, bits, mode, rng)
                    features, edge, _, sufficient = provenance_features(audio, codes, rate, bits)
                    rows.append(dict(split=split, source=source, name=name, bits=bits, encoding=mode, rate=rate,
                                     lossy=label, features=features, edge=edge, sufficient=sufficient))
    return rows, manifest


def arrays(rows, split, width):
    usable = [r for r in rows if r["split"] == split and r["sufficient"]]
    return np.array([r["features"][:width] for r in usable]), np.array([r["lossy"] for r in usable])


def train(rows, names):
    a, b = arrays(rows, "train", len(names))
    x, y = arrays(rows, "validation", len(names))
    results = estimators(a, b, x, y, names)
    return results, selected(results)


def domain_bounds(x):
    lo, hi = np.quantile(x, [.01, .99], axis=0)
    span = np.maximum(1e-9, hi - lo)
    return np.column_stack((lo - .5 * span, hi + .5 * span))


def evaluate(rows, predictor, split, bounds):
    cohort = [r for r in rows if r["split"] == split]
    x, y = arrays(rows, split, len(PROVENANCE_NAMES))
    inside = np.count_nonzero((x < bounds[:, 0]) | (x > bounds[:, 1]), axis=1) <= 2
    p = predictor(x[inside])
    labels = np.array([r["lossy"] for r in cohort])
    supported = np.array([r["sufficient"] for r in cohort])
    in_domain = supported.copy()
    in_domain[supported] = inside
    decision = np.full(len(cohort), -1)
    decision[in_domain] = np.where(p >= HIGH, 1, np.where(p <= LOW, 0, -1))
    baseline = np.array([
        -1 if not r["sufficient"] else int(
            r["edge"] is not None and 14000 <= r["edge"]["estimateHz"] <= 20000 and r["edge"]["medianDropDb"] >= 18)
        for r in cohort
    ])

    def stats(label, pred):
        result = classification(label, pred)
        denominator = np.sum(pred == 0)
        result["noEvidencePrecision"] = float(result["tn"] / denominator) if denominator else None
        return result

    def metrics(pred):
        result = stats(labels, pred)
        if split == "test":
            result["ci95"] = bootstrap(cohort, lambda i: {
                k: v for k, v in stats(labels[i], pred[i]).items()
                if k in {"precision", "recall", "falseMatchRate", "abstentionRate", "noEvidencePrecision"}
            })
        return result

    def group(r):
        if r["lossy"]:
            return r["name"]
        return r["name"].split("-")[0] if r["name"] != "lossless-reference" else r["name"]

    return dict(
        count=len(cohort), supportedCount=int(supported.sum()), inDomainCount=int(in_domain.sum()),
        ml=metrics(decision), cutoffBaseline=metrics(baseline), calibration=reliability(y[inside], p),
        byVariant={
            key: dict(count=len(i), ml=stats(labels[i], decision[i]), baseline=stats(labels[i], baseline[i]))
            for key in sorted({group(r) for r in cohort})
            for i in [[i for i, r in enumerate(cohort) if group(r) == key]]
        },
        byRate={
            str(rate): dict(count=len(i), ml=stats(labels[i], decision[i]), baseline=stats(labels[i], baseline[i]))
            for rate in (44100, 48000)
            for i in [[i for i, r in enumerate(cohort) if r["rate"] == rate]]
        },
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=ROOT / "public/models")
    parser.add_argument("--evaluation", type=Path, default=ROOT / "docs/ml/evaluation-provenance.json")
    args = parser.parse_args()
    start = perf_counter()
    with tempfile.TemporaryDirectory(prefix="labsound-provenance-") as folder:
        rows, manifest = collect(args.dataset, Path(folder))
    prep = perf_counter() - start
    results, choice = train(rows, PROVENANCE_NAMES)
    ablation, ablation_choice = train(rows, CUTOFF_NAMES)
    picked = results[choice]
    train_x, _ = arrays(rows, "train", len(PROVENANCE_NAMES))
    bounds = domain_bounds(train_x)
    validation = evaluate(rows, picked["predict"], "validation", bounds)
    test = evaluate(rows, picked["predict"], "test", bounds)
    splits = [validation, test]

    def category_enabled(metric, call):
        return all((m["ml"][metric] or 0) >= MIN_CATEGORY_PRECISION and
                   sum(m["ml"][k] for k in call) >= MIN_CATEGORY_CALLS for m in splits)

    lossy_enabled = category_enabled("precision", ("tp", "fp"))
    no_evidence_enabled = category_enabled("noEvidencePrecision", ("tn", "fn"))
    calibrated = (lossy_enabled and no_evidence_enabled and
                  all(m["calibration"]["ece"] <= MAX_ECE for m in splits))
    output = args.output / "provenance-v1.json"
    model = dict(schema=1, predictor=picked["export"], thresholds=dict(low=LOW, high=HIGH), bounds=bounds.tolist(),
                 release=dict(consistentWithLossy=lossy_enabled, noEvidence=no_evidence_enabled, probability=calibrated))
    write_json(output, model, compact=True)
    holdout = [r for r in rows if r["split"] == "test" and r["sufficient"]][::27]
    write_json(ROOT / "ml/parity-provenance-model.json",
               [dict(features=r["features"], probability=float(picked["predict"](np.asarray([r["features"]]))[0]))
                for r in holdout], compact=True)
    xa, ya = arrays(rows, "test", len(CUTOFF_NAMES))
    write_json(args.evaluation, dict(
        method="labsound.provenance@1", seed=SEED, splits=SPLITS, sources=manifest,
        ffmpeg=subprocess.check_output(["ffmpeg", "-version"], text=True).splitlines()[0],
        models=model_metrics(results), selected=choice, validation=validation, test=test,
        ablation=dict(features=CUTOFF_NAMES, models=model_metrics(ablation), selected=ablation_choice,
                      testCalibration=reliability(ya, ablation[ablation_choice]["predict"](xa))),
        release=model["release"], thresholds=dict(low=LOW, high=HIGH, maxECE=MAX_ECE,
                                                  minimumPrecision=MIN_CATEGORY_PRECISION, minCalls=MIN_CATEGORY_CALLS),
        modelBytes=output.stat().st_size, preparationSeconds=prep, wallSeconds=perf_counter() - start,
    ))
    print(dict(selected=choice, release=model["release"], calibrationECE=round(test["calibration"]["ece"], 4),
               test={key: test["ml"][key] for key in ("tp", "fp", "tn", "fn", "abstentionRate")},
               prepSeconds=round(prep, 2), wallSeconds=round(perf_counter() - start, 2)))


if __name__ == "__main__":
    main()
