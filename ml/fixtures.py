"""Generate small independent NumPy/sklearn reference fixtures for Vitest."""
import numpy as np

from data import ROOT
from features import MATCH_RATE, match_features, matching_signal
from models import SEED, estimators, write_json


def signal(frames, seed):
    # Bounded integer recurrence and envelope keep samples exact in JS Float32.
    state = seed
    result = np.empty(frames, np.float32)
    for i in range(frames):
        state = (1664525 * state + 1013904223) % (1 << 32)
        result[i] = ((state >> 16) - 32768) * (1 + (i // 7819) % 3) / 262144
    return result


def matching_fixture():
    result = []
    for rate, lag, seed in [(48000, 414, 21), (44100, -441, 67), (48000, None, 123)]:
        a = signal(rate * 4, seed)
        if lag is None:
            b = signal(rate * 4, seed + 1)
        else:
            b = np.roll(a, lag) * np.float32(-.625)
            if lag > 0:
                b[:lag] = 0
            else:
                b[lag:] = 0
        candidates, ambiguous = match_features(matching_signal(a[:, None], rate), matching_signal(b[:, None], rate))
        result.append(dict(rate=rate, sourceLag=lag, seed=seed, ambiguous=ambiguous,
                           candidates=[dict(lagSeconds=k/MATCH_RATE, features=v) for k, v in candidates]))
    return result


def evaluator_fixture():
    rng = np.random.default_rng(SEED)
    x = rng.normal(size=(256, 3))
    y = (x[:, 0] + np.abs(x[:, 1]) / 2 + .2 * x[:, 2] > .5).astype(int)
    validation = x[192:]
    trained = estimators(x[:192], y[:192], validation, y[192:], ["a", "b", "c"])
    keep = [0, 1, 2, 4, 8, 16, 32, 48, 63]
    return dict(features=validation[keep].tolist(), models=[
        dict(model=results["export"], raw=results["raw_validation"][keep].tolist(),
             calibrated=results["predict"](validation[keep]).tolist())
        for results in trained.values()
    ])


def provenance_fixture():
    from provenance import provenance_features
    from scipy.signal import firwin

    result = []
    for rate, bits, channels, seed, filtered in [(44100, 16, 1, 17, False), (48000, 24, 2, 41, False),
                                                  (48000, 16, 1, 0, False), (48000, 24, 1, 31, True)]:
        frames = rate * 4
        quantum = 256 if bits == 24 else 1
        values = np.stack([signal(frames, seed + i) if seed else np.zeros(frames) for i in range(channels)], axis=1)
        if filtered:
            kernel = firwin(129, .55, window="hann", scale=False)
            values = np.apply_along_axis(lambda x: np.convolve(x, kernel, mode="same"), 0, values)
        codes = np.floor(values.astype(float) * 2**(bits-1) / quantum).astype(np.int32) * quantum
        pcm = (codes.astype(np.float32) / 2**(bits-1)).astype(np.float32)
        features, edge, spectrogram, sufficient = provenance_features(pcm, codes, rate, bits)
        result.append(dict(rate=rate, bits=bits, channels=channels, seed=seed, filtered=filtered, features=features,
                           cutoff=edge, sufficient=sufficient, bandProbes=[
                               dict(frame=i, band=j, db=spectrogram[i, j])
                               for i in (0, 14, 53, 127) for j in (0, 3, 12, spectrogram.shape[1]-1)
                           ]))
    return result


if __name__ == "__main__":
    write_json(ROOT / "ml/parity-matching.json", matching_fixture(), compact=True)
    write_json(ROOT / "ml/parity-evaluator.json", evaluator_fixture(), compact=True)
    write_json(ROOT / "ml/parity-provenance.json", provenance_fixture(), compact=True)
