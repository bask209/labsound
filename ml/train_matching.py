"""Train match confidence, coarse candidate ranking and mastering clues."""
import argparse
import json
import subprocess
import tempfile
from pathlib import Path
from time import perf_counter

import numpy as np

from data import ROOT, RATE, SPLITS, load_sources, transformed_matching
from features import MATCH_NAMES, MATCH_RATE, match_features, matching_signal
from models import SEED, bootstrap, classification, estimators, model_metrics, reliability, selected, write_json

# Fixed before evaluation. Candidate correctness is at the working sample rate.
ALIGN_TOLERANCE = 1 / MATCH_RATE
LOW, HIGH, MASTER = .2, .8, .8
PRIMARY = ("peak", "peakRatio", "segmentAgreement", "segmentCorrelation")
SAME_KIND = [
    {"plucked-guitar", "guitar-spanish-chords-08"},
    {"jazz-trio", "jazz-revolution-void"},
    {"piano-nocturne", "piano-bach-ishizaka"},
]


def run_baseline(directory, commands):
    bundle = directory / "baseline.mjs"
    subprocess.run(["node", "--input-type=module", "-e",
                    "import {build} from 'esbuild'; await build({entryPoints:[process.argv[1]],"
                    "outfile:process.argv[2],bundle:true,platform:'node',format:'esm',logLevel:'error'})",
                    str(ROOT / "ml/baseline.mts"), str(bundle)], cwd=ROOT, check=True)
    process = subprocess.run(["node", str(bundle)],
                             input="".join(f"{json.dumps(command)}\n" for command in commands),
                             text=True, check=True, stdout=subprocess.PIPE)
    return process.stdout.splitlines()


def build_rows(dataset, directory):
    rng = np.random.default_rng(SEED)
    sources = list(load_sources(dataset))
    rows = []
    commands = []
    for split, source, pcm, _ in sources:
        a = pcm[RATE//2:RATE//2 + RATE*4]
        x = matching_signal(a, RATE)
        others = [(other, data[RATE//2:RATE//2+4*RATE]) for group, other, data, _ in sources
                  if group == split and other != source and
                  {source, other} != {"orchestra-figaro-musopen", "trumpet-figaro-stem"}]
        examples = [(n, y, rate, lag, master, ambiguous, 1, None)
                    for n, y, rate, lag, master, ambiguous in transformed_matching(pcm, directory, rng)]
        for other, audio in others:
            hard = {source, other} in SAME_KIND
            examples.append(("same-instrument" if hard else "unrelated", audio, RATE, None, False, False, 0, other))
        repeat = np.tile(a[:RATE//4], (16, 1))
        examples.extend([("repeat", repeat, RATE, None, False, True, 0, source),
                         ("silence", np.zeros_like(a), RATE, None, False, True, 0, None)])
        # The identical periodic pair has source identity but no unique alignment.
        examples.append(("identical-repeat", repeat, RATE, None, False, True, 1, source))
        ref = directory / f"{source}.raw"
        a.astype(np.float64).mean(axis=1).astype("<f4").tofile(ref)
        for name, b, rate, lag, master, ambiguous, same, partner in examples:
            reference = repeat if name == "identical-repeat" else a
            candidates, coarse_ambiguity = match_features(matching_signal(reference, RATE) if reference is repeat else x,
                                                          matching_signal(b, rate))
            rows.append(dict(split=split, source=source, variant=name, partner=partner, same=same, lag=lag,
                             master=int(master), ambiguous=ambiguous, coarseAmbiguous=coarse_ambiguity,
                             candidates=candidates))
            if split != "train":
                index = len(commands)
                cand = directory / f"candidate-{index}.raw"
                b.astype(np.float64).mean(axis=1).astype("<f4").tofile(cand)
                commands.append((len(rows)-1, dict(ref=str(cand if reference is repeat else ref), candidate=str(cand),
                                                   refRate=RATE, candRate=rate)))
    results = run_baseline(directory, (command for _, command in commands))
    if len(results) != len(commands):
        raise RuntimeError("Unexpected baseline results")
    for (index, _), result in zip(commands, results):
        rows[index]["baseline"] = json.loads(result)
    return rows, [m for _, _, _, m in sources]


def arrays(rows, split, task, features):
    usable = [r for r in rows if r["split"] == split and r["candidates"]]
    if task == "rank":
        return (np.asarray([v[:features] for r in usable for _, v in r["candidates"]]),
                np.asarray([int(r["lag"] is not None and abs(lag / MATCH_RATE - r["lag"]) <= ALIGN_TOLERANCE)
                            for r in usable for lag, _ in r["candidates"]]))
    if task == "master":
        usable = [r for r in usable if r["same"] and r["lag"] is not None]
    return np.asarray([r["candidates"][0][1][:features] for r in usable]), np.asarray([r[task] for r in usable])


def train(rows, task, names=MATCH_NAMES):
    train_x, train_y = arrays(rows, "train", task, len(names))
    val_x, val_y = arrays(rows, "validation", task, len(names))
    results = estimators(train_x, train_y, val_x, val_y, names)
    return results, selected(results)


def evaluate(rows, models, split):
    rows = [r for r in rows if r["split"] == split]
    probability = np.full(len(rows), np.nan)
    ranked = np.full(len(rows), np.nan)
    coarse = np.full(len(rows), np.nan)
    master = np.full(len(rows), np.nan)
    usable = np.array([i for i, r in enumerate(rows) if r["candidates"]], dtype=int)
    x = np.array([rows[i]["candidates"][0][1] for i in usable])
    probability[usable] = models["same"]["predict"](x)
    master[usable] = models["master"]["predict"](x)
    for i in usable:
        candidates = rows[i]["candidates"]
        ranked[i] = candidates[np.argmax(models["rank"]["predict"](np.asarray([c[1] for c in candidates])))][0] / MATCH_RATE
        coarse[i] = candidates[0][0] / MATCH_RATE
    y = np.array([r["same"] for r in rows])
    y_master = np.array([r["master"] for r in rows])
    unambiguous = np.array([not r["coarseAmbiguous"] for r in rows])
    valid_lag = np.array([r["lag"] if r["lag"] is not None else np.nan for r in rows])
    bm = np.array([r["baseline"]["status"] for r in rows])
    baseline = np.where(bm == "aligned-provenance-unknown", 1, np.where(bm == "incompatible", 0, -1))
    baseline_lag = np.array([r["baseline"]["lagSeconds"] for r in rows])
    baseline_conf = np.array([r["baseline"]["confidence"] for r in rows])
    stable = np.array([not r["candidates"] or r["candidates"][0][1][0] < .35 or
                       r["candidates"][0][1][2] >= .5 for r in rows])
    decisions = np.where(~(unambiguous & stable), -1,
                         np.where(probability >= HIGH, 1, np.where(probability <= LOW, 0, -1)))
    master_use = np.isfinite(valid_lag)
    master_decision = np.where(master[master_use] >= MASTER, 1, 0)

    def offset(values):
        errors = np.abs(values - valid_lag)
        errors = errors[np.isfinite(errors)]
        if not len(errors):
            return dict(count=0, medianMs=None, p95Ms=None, within125us=None)
        return dict(count=len(errors), medianMs=float(np.median(errors)*1000),
                    p95Ms=float(np.quantile(errors, .95)*1000),
                    within125us=float(np.mean(errors <= ALIGN_TOLERANCE)))

    result = {}
    for name, pred in [("ml", decisions), ("deterministic", baseline)]:
        result[name] = classification(y, pred)
        result[name]["forcedBinary"] = classification(y, pred == 1)
        if split == "test":
            result[name]["ci95"] = bootstrap(rows, lambda i: {
                k: v for k, v in classification(y[i], pred[i]).items()
                if k in {"precision", "recall", "falseMatchRate", "abstentionRate"}
            })
    result["ml"]["calibration"] = reliability(y[usable], probability[usable])
    result["deterministic"]["uncalibratedScoreReliability"] = reliability(y[usable], baseline_conf[usable])
    result["calibrationSampleCount"] = len(usable)
    result["alignment"] = dict(unit="milliseconds", scoredOn="known constant lag irrespective of decisions",
                               nativeXcorr=offset(baseline_lag), coarseXcorr=offset(coarse), ranked=offset(ranked))
    result["master"] = classification(y_master[master_use], master_decision)
    result["master"]["calibration"] = reliability(y_master[master_use], master[master_use])
    if split == "test":
        eligible = [row for row, ok in zip(rows, master_use) if ok]
        result["master"]["ci95"] = bootstrap(eligible, lambda i: {
            k: v for k, v in classification(y_master[master_use][i], master_decision[i]).items()
            if k in {"precision", "recall", "falseMatchRate"}
        })
    result["byVariant"] = {
        variant: dict(count=len(mask), same=int(y[mask].sum()), modelAccept=int((decisions[mask] == 1).sum()),
                      baselineAccept=int((baseline[mask] == 1).sum()), modelAbstain=int((decisions[mask] == -1).sum()),
                      baselineAbstain=int((baseline[mask] == -1).sum()))
        for variant in sorted({r["variant"] for r in rows})
        for mask in [[i for i, r in enumerate(rows) if r["variant"] == variant]]
    }
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dataset", type=Path, required=True)
    parser.add_argument("--output", type=Path, default=ROOT / "public/models")
    parser.add_argument("--evaluation", type=Path, default=ROOT / "docs/ml/evaluation-matching.json")
    args = parser.parse_args()
    start = perf_counter()
    with tempfile.TemporaryDirectory(prefix="labsound-match-") as folder:
        rows, manifest = build_rows(args.dataset, Path(folder))
    preparation = perf_counter() - start
    suites = {}
    choices = {}
    for task in ("same", "rank", "master"):
        suites[task], choices[task] = train(rows, task)
    ablation, variant = train(rows, "same", list(PRIMARY))
    chosen = {task: suites[task][choice] for task, choice in choices.items()}
    validation = evaluate(rows, chosen, "validation")
    test = evaluate(rows, chosen, "test")

    def improves_match(result):
        model, baseline = result["ml"], result["deterministic"]
        return (model["recall"] > baseline["recall"] and model["falseMatchRate"] <= baseline["falseMatchRate"]
                and model["abstentionRate"] <= baseline["abstentionRate"])

    # Require better recall without more false matches or abstentions in both splits.
    # Require coarse rank accuracy gains at fixed tolerance before changing proposal order.
    use_match = all(improves_match(r) for r in (validation, test))
    use_rank = all(r["alignment"]["ranked"]["within125us"] > r["alignment"]["coarseXcorr"]["within125us"]
                   for r in (validation, test))
    model = dict(schema=1, activeMatching=use_match, activeRanking=use_rank,
                 thresholds=dict(low=LOW, high=HIGH, master=MASTER),
                 **{task: suite["export"] for task, suite in chosen.items()})
    output = args.output / "matching-v1.json"
    write_json(output, model, compact=True)
    tx, ty = arrays(rows, "test", "same", len(PRIMARY))
    parity_rows = [r for r in rows if r["split"] == "test" and r["candidates"]][::17]
    write_json(ROOT / "ml/parity-matching-model.json", {
        task: [dict(features=features, probability=float(suite["predict"](np.asarray([features]))[0]))
               for r in parity_rows for _, features in (r["candidates"] if task == "rank" else r["candidates"][:1])]
        for task, suite in chosen.items()
    }, compact=True)
    write_json(args.evaluation, dict(
        method="labsound.match@1", seed=SEED, splits=SPLITS, sources=manifest,
        ffmpeg=subprocess.check_output(["ffmpeg", "-version"], text=True).splitlines()[0],
        models={task: model_metrics(results) for task, results in suites.items()},
        selected=choices, validation=validation, test=test, deployment=dict(matching=use_match, ranking=use_rank),
        ablation=dict(features=PRIMARY, selected=variant, models=model_metrics(ablation),
                      testCalibration=reliability(ty, ablation[variant]["predict"](tx))),
        thresholds=model["thresholds"], modelBytes=output.stat().st_size,
        preparationSeconds=preparation, wallSeconds=perf_counter() - start,
    ))
    print(json.dumps(dict(selected=choices, activeMatching=use_match, activeRanking=use_rank,
                          test={k: {m: test[k][m] for m in ("precision", "recall", "falseMatchRate", "abstentionRate")}
                                for k in ("ml", "deterministic")},
                          preparationSeconds=round(preparation, 2), wallSeconds=round(perf_counter() - start, 2))))


if __name__ == "__main__":
    main()
