"""Run the shipped DSP and v1 models on source-disjoint alignment cases."""
import argparse
import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.preprocessing import StandardScaler
from data import ROOT, RATE, codecs, convert, filter_low
from dev_sources import development_sources
from models import SEED, bootstrap, reliability, write_json

TOLERANCE = .000125
ADVISORY_THRESHOLD = .8
FEATURES = ["correlation", "agreement", "logSupport", "spanSeconds", "logUncertaintyMs"]
METHODS = ("v1Dsp", "v1LabDsp", "v1Model", "v2", "v2Calibrated")


def hypotheses(pcm, tmp):
    def silence(seconds):
        return np.zeros((round(seconds * RATE), pcm.shape[1]), np.float32)
    def shifted(seconds, audio=pcm):
        return np.concatenate((silence(seconds), audio))
    yield "constant", pcm, pcm, RATE, 0, "stable"
    yield "short-37-samples", pcm[:RATE], np.concatenate((silence(37 / RATE), pcm[:RATE])), RATE, 37/RATE, "stable"
    yield "arbitrary-positive", pcm, shifted(5.27), RATE, 5.27, "stable"
    trim = round(2.7318 * RATE)
    yield "arbitrary-negative", pcm, pcm[trim:], RATE, -trim/RATE, "stable"
    yield "leading-silence", shifted(2.35), shifted(6.11), RATE, 3.76, "stable"
    yield "different-master", pcm, shifted(.17, .75 * pcm + .65 * filter_low(pcm, RATE, 900, 2)), RATE, .17, "stable"
    mono = pcm.mean(axis=1, keepdims=True)
    stereo = pcm if pcm.shape[1] == 2 else np.column_stack((mono[:, 0] * .7, mono[:, 0] * 1.3))
    yield "mixed-layout", stereo, mono, RATE, 0, "stable"
    yield "different-rate", pcm, convert(shifted(.193), RATE, 44100), 44100, .193, "stable"
    yield "polarity", pcm, shifted(.29, -.8 * pcm), RATE, .29, "stable"
    for name, audio in codecs(pcm, RATE, tmp, only={"mp3-64", "aac-128", "opus-96", "vorbis-112"}):
        yield name, pcm, shifted(1.23, audio), RATE, 1.23, "stable"
    yield "clock-drift-500ppm", pcm, convert(pcm, 2000, 2001), RATE, None, "drift"
    cut = len(pcm) // 2
    yield "structural-insert", pcm, np.concatenate((pcm[:cut], silence(.371), pcm[cut:])), RATE, None, "edited"
    unique = pcm[:min(4 * RATE, len(pcm)//2)]
    yield "repeated-sections", unique, np.tile(unique, (3, 1)), RATE, None, "ambiguous"
    yield "silence", pcm, np.zeros_like(pcm), RATE, None, "insufficient"


class MatchingRunner:
    def __init__(self, tmp):
        self.tmp = tmp

    def __enter__(self):
        bundle = self.tmp / "matching.mjs"
        subprocess.run(["node", "--input-type=module", "-e",
                        "import {build} from 'esbuild'; await build({entryPoints:[process.argv[1]],"
                        "outfile:process.argv[2],bundle:true,platform:'node',format:'esm',logLevel:'error'})",
                        str(ROOT / "ml/evaluate_matching_entry.ts"), str(bundle)], cwd=ROOT, check=True)
        self.child = subprocess.Popen(["node", str(bundle)], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        return self

    def __exit__(self, exc_type, *_):
        self.child.stdin.close()
        if self.child.wait() and exc_type is None:
            raise RuntimeError("Matching runner failed")
        self.child.stdout.close()

    def run(self, source, ref, cand, rate, v1=True):
        payload = {"v1": v1}
        for name, pcm, sample_rate in [("reference", ref, RATE), ("candidate", cand, rate)]:
            path = self.tmp / (name + ".f32")
            path.write_bytes(pcm.astype("<f4", copy=False).tobytes())
            payload[name] = dict(path=str(path), channels=pcm.shape[1], rate=sample_rate, id=source)
        self.child.stdin.write(json.dumps(payload) + "\n")
        self.child.stdin.flush()
        result = self.child.stdout.readline()
        if not result:
            raise RuntimeError("Matching runner produced no result")
        return json.loads(result)


def collect(sources, runner, v1=True):
    rows = []
    available = [(lineage, pcm) for lineage, pcm in sources if pcm is not None]
    for lineage, pcm in available:
        source, split, session = (lineage[k] for k in ("source", "split", "session"))
        print(f"matching: {source}", flush=True)
        other = next(x for x, _ in available if x["split"] == split and x["session"] != session)
        other_pcm = next(audio for src, audio in available if src is other)
        cases = list(hypotheses(pcm, runner.tmp)) + [("different-source", pcm, other_pcm, RATE, None, "incompatible")]
        for name, ref, cand, rate, lag, condition in cases:
            measured = runner.run(source, ref, cand, rate, v1 and split != "train")
            v2 = measured["v2"]
            v2["decision"] = 1 if v2["condition"] == "stable" else 0 if v2["condition"] == "incompatible" else -1
            rows.append(dict(source=source, session=session, split=split, variant=name, expectedLag=lag,
                             expectedCondition=condition, candidateSession=other["session"] if name == "different-source" else session,
                             **measured))
    return rows


def correct(row, method):
    answer = row[method]
    return (row["expectedLag"] is not None and answer["lag"] is not None and
            abs(answer["lag"] - row["expectedLag"]) <= TOLERANCE)


def summarize(rows, method):
    positive = np.array([row["expectedLag"] is not None for row in rows])
    correct_offsets = np.array([correct(row, method) for row in rows])
    decision = np.array([row[method]["decision"] for row in rows])

    def count(i):
        accepts = decision[i] == 1
        tp = int((accepts & correct_offsets[i]).sum())
        wrong = int((accepts & ~correct_offsets[i]).sum())
        fp = int((accepts & ~positive[i]).sum())
        neg, pos = int((~positive[i]).sum()), int(positive[i].sum())
        return dict(cases=len(i), positives=pos, accepted=int(accepts.sum()), truePositive=tp,
                    falsePositive=fp, wrongOffset=wrong - fp, abstained=int((decision[i] == -1).sum()),
                    precision=tp / (tp + wrong) if tp + wrong else None,
                    recall=tp / pos if pos else None, falsePositiveRate=fp / neg if neg else None,
                    abstentionRate=float((decision[i] == -1).mean()))
    report = count(np.arange(len(rows)))
    report["ci95"] = bootstrap([{"source": r["session"]} for r in rows], lambda i: {
        k: v for k, v in count(i).items() if k in {"precision", "recall", "falsePositiveRate", "abstentionRate"}})
    errors = [abs(r[method]["lag"] - r["expectedLag"]) * 1000 for r in rows
              if r["expectedLag"] is not None and r[method]["decision"] == 1 and r[method]["lag"] is not None]
    report["acceptedOffsetErrorMs"] = dict(median=float(np.median(errors)), p95=float(np.quantile(errors, .95))) if errors else None
    return report


def apply_calibration(rows, predictor, threshold=ADVISORY_THRESHOLD):
    for row in rows:
        result = row["v2"]
        score = predictor(result["features"])
        row["v2Calibrated"] = dict(lag=result["lag"], score=score,
                                   decision=-1 if result["decision"] == 1 and score < threshold else result["decision"])


def evaluate(rows, methods=METHODS):
    report = {m: summarize(rows, m) for m in methods}
    if "v2Calibrated" in methods:
        y = np.array([int(correct(row, "v2")) for row in rows])
        report["calibration"] = {
            "v2Raw": reliability(y, np.array([row["v2"]["confidence"] for row in rows])),
            "v2Calibrated": reliability(y, np.array([row["v2Calibrated"]["score"] for row in rows])),
        }
    report["cases"] = [
        {**{key: row[key] for key in ("source", "session", "variant", "expectedLag", "expectedCondition")},
         **({"candidateSession": row["candidateSession"]} if "candidateSession" in row else {}),
         **{m: {key: v for key, v in row[m].items() if key not in ("segments", "candidates", "features")}
            for m in methods}} for row in rows]
    return report


def long_validation(sources, runner):
    """Exercise whole-recording search with three source excerpts spread across ten minutes."""
    duration = 600
    lag = 7.375
    shift = round(lag * RATE)
    rows = []
    for lineage, pcm in sources:
        if pcm is None or lineage["split"] != "validation":
            continue
        print(f"matching 10 minutes: {lineage['source']}", flush=True)
        reference = np.zeros((duration * RATE, 1), np.float32)
        size = 2 * RATE
        for time, start in zip((31, 279, 586), (0, (len(pcm) - size) // 2, len(pcm) - size)):
            reference[time * RATE:time * RATE + size, 0] = pcm[start:start + size].mean(axis=1)
        candidate = np.zeros((len(reference) + shift, 1), np.float32)
        candidate[shift:] = reference
        measured = runner.run(lineage["source"], reference, candidate, RATE)
        result = measured["v2"]
        result["decision"] = 1 if result["condition"] == "stable" else 0 if result["condition"] == "incompatible" else -1
        rows.append(dict(**lineage, variant="ten-minutes-sparse", expectedLag=lag, expectedCondition="stable", **measured))
    return rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--raw", type=Path, required=True)
    parser.add_argument("--validate-only", action="store_true", help="Re-evaluate the exported weights without refitting")
    parser.add_argument("--long-only", action="store_true", help="Add 10-minute validation to the existing evaluation without refitting")
    args = parser.parse_args()
    sources = list(development_sources(args.raw))
    path = ROOT / "docs/ml/evaluation-matching-v2.json"
    if args.long_only or args.validate_only:
        model = json.loads((ROOT / "public/models/matching-v2.json").read_text())
        with tempfile.TemporaryDirectory(prefix="labsound-matching-eval-") as tmp, MatchingRunner(Path(tmp)) as runner:
            rows = long_validation(sources, runner) if args.long_only else collect(
                [(src, pcm) for src, pcm in sources if src["split"] == "validation"], runner)
        from train_recording_provenance import exported_predict
        apply_calibration(rows, lambda x: exported_predict(model["predictor"], x), model["threshold"])
        report = json.loads(path.read_text())
        report["longValidation" if args.long_only else "validation"] = evaluate(rows)
        write_json(path, report)
        return
    with tempfile.TemporaryDirectory(prefix="labsound-matching-v2-") as tmp, MatchingRunner(Path(tmp)) as runner:
        rows = collect(sources, runner)
    train = [row for row in rows if row["split"] == "train"]
    validation = [row for row in rows if row["split"] == "validation"]
    x = np.asarray([row["v2"]["features"] for row in train])
    y = np.asarray([int(correct(row, "v2")) for row in train])
    scaler = StandardScaler().fit(x)
    classifier = LogisticRegression(C=.5, random_state=SEED).fit(scaler.transform(x), y)
    predict = lambda features: float(classifier.predict_proba(scaler.transform([features]))[0, 1])
    coef = classifier.coef_[0] / scaler.scale_
    estimator = dict(kind="logistic", coefficients=coef.tolist(), intercept=float(classifier.intercept_[0] - coef @ scaler.mean_))
    model = dict(method="labsound.match.confidence@2", threshold=ADVISORY_THRESHOLD,
                 predictor=dict(schema=1, features=FEATURES, estimator=estimator))
    apply_calibration(validation, predict)
    report = evaluate(validation)
    write_json(ROOT / "public/models/matching-v2.json", model, compact=True)
    write_json(ROOT / "ml/parity-matching-v2.json", [
        dict(features=row["v2"]["features"], score=predict(row["v2"]["features"]))
        for row in validation[::max(1, len(validation)//12)][:12]])
    write_json(path, dict(
        method=model["method"], sources=[src for src, _ in sources], seed=SEED,
        offsetToleranceSeconds=TOLERANCE, scoreThreshold=ADVISORY_THRESHOLD, trainingCases=len(train),
        validation=report))
    for method in METHODS:
        print(method, report[method], flush=True)


if __name__ == "__main__":
    main()
