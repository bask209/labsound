"""CPU estimators, independent sklearn export, and fixed metric conventions."""
import json
from time import perf_counter

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import brier_score_loss, log_loss
from sklearn.preprocessing import StandardScaler

SEED = 20261201


def write_json(path, data, compact=False):
    path.write_text(json.dumps(data, allow_nan=False, indent=None if compact else 2,
                               separators=(",", ":") if compact else None) + "\n")


def estimators(train_x, train_y, val_x, val_y, names):
    model_results = {}
    for family in ("logistic", "hist-gradient-boosting"):
        start = perf_counter()
        if family == "logistic":
            scale = StandardScaler().fit(train_x)
            model = LogisticRegression(C=.5, random_state=SEED).fit(scale.transform(train_x), train_y)
            coef = model.coef_[0] / scale.scale_
            estimator = dict(kind=family, coefficients=coef.tolist(),
                             intercept=float(model.intercept_[0] - coef @ scale.mean_))
            decision = lambda x, m=model, s=scale: m.decision_function(s.transform(x))
            predict = lambda x: model.predict_proba(scale.transform(x))[:, 1]
        else:
            model = HistGradientBoostingClassifier(max_iter=48, learning_rate=.1, max_leaf_nodes=7,
                                                   min_samples_leaf=8, l2_regularization=1,
                                                   early_stopping=False, random_state=SEED).fit(train_x, train_y)
            trees = []
            for iteration in model._predictors:
                tree = iteration[0].nodes
                trees.append([[float(n["value"])] if n["is_leaf"] else
                              [int(n["feature_idx"]), float(n["num_threshold"]), int(n["left"]), int(n["right"])]
                              for n in tree])
            estimator = dict(kind=family, intercept=float(model._baseline_prediction.item()), trees=trees)
            decision = model.decision_function
            predict = lambda x: model.predict_proba(x)[:, 1]
        # Bind the per-family estimators before collecting the next family.
        raw = decision(val_x)
        calibration = LogisticRegression(C=1, random_state=SEED).fit(raw.reshape(-1, 1), val_y)
        parameters = dict(slope=float(calibration.coef_[0, 0]), intercept=float(calibration.intercept_[0]))
        export = dict(schema=1, features=names, estimator=estimator, calibration=parameters)
        calibrated = lambda x, d=decision, c=calibration: c.predict_proba(d(x).reshape(-1, 1))[:, 1]
        model_results[family] = dict(
            export=export, predict=calibrated,
            raw_validation=predict(val_x),
            fit_seconds=perf_counter() - start,
            validation_log_loss=log_loss(val_y, calibrated(val_x)),
            validation_brier=brier_score_loss(val_y, calibrated(val_x)),
        )
    return model_results


def selected(results):
    return min(results, key=lambda key: results[key]["validation_log_loss"])


def model_metrics(results):
    return {name: {key: value for key, value in model.items()
                   if key not in {"export", "predict", "raw_validation"}}
            for name, model in results.items()}


def reliability(y, p):
    y, p = np.array(y), np.array(p)
    buckets = np.minimum(4, (p * 5).astype(int))
    bins = []
    for i in range(5):
        mask = buckets == i
        bins.append(dict(start=i/5, end=(i+1)/5, count=int(mask.sum()),
                         meanProbability=float(p[mask].mean()) if mask.any() else None,
                         fractionPositive=float(y[mask].mean()) if mask.any() else None))
    ece = sum(b["count"] * abs(b["meanProbability"] - b["fractionPositive"]) for b in bins if b["count"])
    return dict(ece=float(ece / len(y)), brier=float(brier_score_loss(y, p)), bins=bins)


def classification(y, decision):
    y, decision = np.asarray(y), np.asarray(decision)
    tp = int(np.sum((y == 1) & (decision == 1)))
    fp = int(np.sum((y == 0) & (decision == 1)))
    tn = int(np.sum((y == 0) & (decision == 0)))
    fn = int(np.sum((y == 1) & (decision == 0)))
    def ratio(n, d):
        return n / d if d else None
    return dict(tp=tp, fp=fp, tn=tn, fn=fn, precision=ratio(tp, tp + fp),
                recall=ratio(tp, int((y == 1).sum())), falseMatchRate=ratio(fp, int((y == 0).sum())),
                abstentionRate=float(np.mean(decision == -1)))


def bootstrap(rows, evaluate, replicates=1000):
    groups = {source: np.array([i for i, row in enumerate(rows) if row["source"] == source])
              for source in sorted({row["source"] for row in rows})}
    rng = np.random.default_rng(SEED)
    sources = list(groups)
    results = [evaluate(np.concatenate([groups[k] for k in rng.choice(sources, len(sources))]))
               for _ in range(replicates)]
    estimates = {}
    for key in results[0]:
        values = [r[key] for r in results if r[key] is not None]
        if values:
            estimates[key] = [float(v) for v in np.quantile(values, [.025, .975])]
    return estimates
