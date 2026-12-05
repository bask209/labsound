"""Fit provenance interval scores and evaluate whole-recording abstention on development data."""
import argparse
import json
from pathlib import Path
import subprocess
import tempfile

import numpy as np
from scipy.special import expit
from data import ROOT, RATE, codecs, convert, filter_low
from dev_sources import development_sources, restored, browser_codecs
from models import SEED, bootstrap, classification, estimators, model_metrics, selected, write_json
from provenance import PROVENANCE_NAMES, provenance_features
from train_provenance import repack, domain_bounds

THRESHOLDS = dict(low=.18, high=.88)
COVERAGE = .6
V1_THRESHOLDS = dict(low=.2, high=.8)


def starts(frames, rate):
    size = 4 * rate
    count = min(7, frames // size)
    if count == 1:
        return [(frames - size) // 2]
    return [i * (frames - size) // (count - 1) for i in range(count)]


def variants(pcm, tmp, use_wasm):
    rate = RATE
    source = pcm * .65
    yield "reference", rate, source, 0
    yield "gradual-eq", rate, .45 * source + .55 * filter_low(source, rate, 6800, 2), 0
    for edge in (12000, 15250, 18500, 19800):
        yield f"lowpass-{edge}", rate, filter_low(source, rate, edge, 5), 0
    yield "restored-noise-reduced", rate, restored(source, rate), 0
    for old_rate in (16000, 22050, 32000):
        old = convert(source, rate, old_rate)
        yield f"polyphase-src-{old_rate}", rate, convert(old, old_rate, rate)[:len(source)], 0
        ii = np.arange(len(source)) * old_rate // rate
        yield f"hold-src-{old_rate}", rate, old[ii.clip(max=len(old) - 1)], 0
    native44 = convert(source, rate, 44100)
    yield "reference-44100", 44100, native44, 0
    for name, decoded in codecs(source, rate, tmp):
        yield name, rate, decoded, 1
    for name, decoded in codecs(native44, 44100, tmp, only={"mp3-128", "aac-128", "vorbis-112"}):
        yield name + "-44100", 44100, decoded, 1
    cutoff = filter_low(source, rate, 14500, 4)
    for name, decoded in codecs(cutoff, rate, tmp, only={"mp3-128", "aac-128", "opus-96", "vorbis-112"}):
        yield "eq-before-" + name, rate, decoded, 1
    if use_wasm:
        for name, decoded in browser_codecs(source, rate, tmp):
            yield name, rate, decoded, 1


def measurement(pcm, codes, rate, bits):
    features, _, _, sufficient = provenance_features(pcm, codes, rate, bits)
    return np.asarray(features), sufficient


def collect(sources, tmp, use_wasm):
    rows = []
    for lineage, pcm in sources:
        if pcm is None:
            continue
        print(f"provenance: {lineage['source']}", flush=True)
        rng = np.random.default_rng(SEED)
        for n, (name, rate, transformed, lossy) in enumerate(variants(pcm, tmp, use_wasm)):
            bits, mode = [(16, "round"), (24, "round"), (24, "expanded"), (24, "dither")][n % 4]
            audio, codes = repack(transformed, rate, bits, mode, rng)
            size = 4 * rate
            intervals = [measurement(audio[i:i+size], codes[i:i+size], rate, bits) for i in starts(len(audio), rate)]
            if not intervals:
                continue
            rows.append(dict(**lineage, variant=name, label=lossy, rate=rate, bits=bits,
                             first=measurement(audio[:size], codes[:size], rate, bits), intervals=intervals))
    return rows


def exported_predict(model, features):
    estimator = model["estimator"]
    if estimator["kind"] == "logistic":
        raw = features @ np.asarray(estimator["coefficients"]) + estimator["intercept"]
    else:
        raw = estimator["intercept"]
        for tree in estimator["trees"]:
            node = tree[0]
            while len(node) != 1:
                feature, threshold, left, right = node
                node = tree[left if np.float32(features[feature]) <= threshold else right]
            raw += node[0]
    if "calibration" in model:
        raw = model["calibration"]["slope"] * raw + model["calibration"]["intercept"]
    return float(expit(raw))


def call(interval, bounds, predictor, thresholds, release=(True, True)):
    features, sufficient = interval
    if not sufficient or ((features < bounds[:, 0]) | (features > bounds[:, 1])).sum() > 2:
        return -1, None
    score = predictor(features)
    return (1 if score >= thresholds["high"] and release[0] else
            0 if score <= thresholds["low"] and release[1] else -1), score


def aggregate(calls, coverage=COVERAGE):
    required = max(min(2, len(calls)), int(np.ceil(coverage * len(calls))))
    positive, negative = calls.count(1), calls.count(0)
    if positive and negative:
        return -1
    return 1 if positive >= required else 0 if negative >= required else -1


def metrics(rows, decisions):
    y, d = np.array([r["label"] for r in rows]), np.asarray(decisions)
    def calculate(indices):
        stats = classification(y[indices], d[indices])
        return dict(precision=stats["precision"], recall=stats["recall"],
                    falsePositiveRate=stats["falseMatchRate"], abstentionRate=stats["abstentionRate"])
    result = classification(y, d)
    result["controls"] = int((y == 0).sum())
    result["positives"] = int((y == 1).sum())
    result["ci95"] = bootstrap([{"source": r["session"]} for r in rows], calculate)
    return result


def evaluate(rows, v2, python_predict=None):
    v1 = json.loads((ROOT / "public/models/provenance-v1.json").read_text())
    v1_bounds, v2_bounds = map(np.asarray, [v1["bounds"], v2["bounds"]])
    if python_predict is None:
        python_predict = lambda features: exported_predict(v2["predictor"], features)
    results = []
    for row in rows:
        first, score = call(row["first"], v1_bounds, lambda x: exported_predict(v1["predictor"], x),
                            V1_THRESHOLDS, (v1["release"]["consistentWithLossy"], v1["release"]["noEvidence"]))
        intervals = [call(interval, v2_bounds, python_predict, v2["thresholds"]) for interval in row["intervals"]]
        final = aggregate([x[0] for x in intervals], v2["minimumCoverage"])
        results.append(dict(source=row["source"], session=row["session"], variant=row["variant"],
                            label=row["label"], v1=first, v1Score=score, v2=final, intervals=intervals))
    return {**{v: metrics(results, [r[v] for r in results]) for v in ("v1", "v2")},
            "bySource": {source: [row for row in results if row["source"] == source]
                         for source in sorted({row["source"] for row in results})}}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw", required=True, type=Path)
    parser.add_argument("--skip-wasm", action="store_true")
    args = parser.parse_args()
    sources = list(development_sources(args.raw))
    with tempfile.TemporaryDirectory(prefix="labsound-provenance-v2-") as tmp:
        rows = collect(sources, Path(tmp), not args.skip_wasm)
    def arrays(split):
        data = [(x, r["label"]) for r in rows if r["split"] == split for x, ok in r["intervals"] if ok]
        return np.asarray([x for x, _ in data]), np.asarray([y for _, y in data])
    a, b = arrays("train")
    x, y = arrays("validation")
    fitted = estimators(a, b, x, y, PROVENANCE_NAMES)
    family = selected(fitted)
    best = fitted[family]
    model = dict(method="labsound.provenance@2", predictor=best["export"], bounds=domain_bounds(a).tolist(),
                 thresholds=THRESHOLDS, minimumCoverage=COVERAGE)
    predict = lambda f: float(best["predict"](np.asarray([f]))[0])
    evaluation = evaluate([r for r in rows if r["split"] == "validation"], model, predict)
    version = subprocess.check_output(["ffmpeg", "-version"], text=True).splitlines()[0]
    write_json(ROOT / "public/models/provenance-v2.json", model, compact=True)
    write_json(ROOT / "ml/parity-provenance-v2.json", [
        dict(features=f.tolist(), score=predict(f)) for f in x[::max(1, len(x)//12)][:12]])
    write_json(ROOT / "docs/ml/evaluation-provenance-v2.json", dict(
        method=model["method"], sources=[src for src, _ in sources], seed=SEED, ffmpeg=version, wasm=not args.skip_wasm,
        selected=family, selection=model_metrics(fitted), thresholds=THRESHOLDS, minimumCoverage=COVERAGE,
        trainingIntervals=len(a), validationIntervals=len(x), validation=evaluation))
    for method in ("v1", "v2"):
        print(method, evaluation[method], flush=True)


if __name__ == "__main__":
    main()
