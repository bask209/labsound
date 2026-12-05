"""Independent NumPy feature reference for the browser implementation."""
import numpy as np

MATCH_RATE = 8000
MATCH_SECONDS = 4
MAX_LAG = MATCH_RATE // 2
FRAME_SIZE = 512
FRAME_COUNT = 24
EPSILON = 1e-20
MATCH_NAMES = [
    "peak", "peakRatio", "segmentAgreement", "segmentCorrelation", "melDistance", "chromaSimilarity",
    "landmarkOverlap", "coherenceLow", "coherenceMid", "coherenceHigh",
    "meanLevelDifferenceDb", "levelDifferenceSdDb",
]


def hann(size):
    return 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(size) / size)


def matching_signal(pcm, rate):
    mono = pcm[:rate * MATCH_SECONDS].astype(np.float64).mean(axis=1).astype(np.float32)
    boundaries = np.arange(MATCH_SECONDS * MATCH_RATE + 1) * rate / MATCH_RATE
    index = boundaries.astype(int)
    integral = np.append(0., np.cumsum(mono, dtype=np.float64))
    area = integral[index] + (boundaries - index) * np.append(mono, 0.)[index]
    return (np.diff(area) / np.diff(boundaries)).astype(np.float32)


def correlations(a, b):
    n = len(a)
    size = 1 << (n + MAX_LAG - 1).bit_length()
    raw = np.fft.irfft(np.fft.rfft(a.astype(float), size).conj() * np.fft.rfft(b.astype(float), size), size)
    lag = np.arange(-MAX_LAG, MAX_LAG + 1)
    start, end = np.maximum(0, -lag), np.minimum(n, n - lag)
    count = end - start

    def moments(x, lo, hi):
        x = x.astype(np.float64)
        sx = np.r_[0., x.cumsum()]
        sx2 = np.r_[0., (x * x).cumsum()]
        total = sx[hi] - sx[lo]
        return total, sx2[hi] - sx2[lo] - total**2 / count

    a_sum, va = moments(a, start, end)
    b_sum, vb = moments(b, start + lag, end + lag)
    valid = np.minimum(va, vb) > count * 1e-16
    out = np.zeros(len(lag))
    dot = raw[lag] - a_sum * b_sum / count
    out[valid] = np.minimum(1., np.abs(dot[valid]) / np.sqrt(va[valid] * vb[valid]))
    return out


def peaks(scores):
    left, right = np.r_[-1., scores[:-1]], np.r_[scores[1:], -1.]
    local = np.flatnonzero((scores > left) & (scores >= right))
    return local[np.lexsort((local, abs(local - MAX_LAG), -scores[local]))]


FREQ = np.arange(1, FRAME_SIZE // 2 + 1) * MATCH_RATE / FRAME_SIZE
MEL = np.log1p(FREQ / 700) * 17 / np.log1p(MATCH_RATE / 1400)
MEL_WEIGHTS = np.maximum(0, 1 - abs(MEL[:, None] - np.arange(1, 17)))
PITCH = np.floor(69 + 12 * np.log2(FREQ / 440) + 0.5).astype(int) % 12
CHROMA = (PITCH[:, None] == np.arange(12)) & (FREQ[:, None] >= 55)
BANDS = np.digitize(FREQ, [400, 1500])
WINDOW = hann(FRAME_SIZE)


def landmarks(row):
    local = np.flatnonzero((row[3:-1] > row[2:-2]) & (row[3:-1] >= row[4:])) + 3
    order = local[np.argsort(-row[local], kind="stable")[:2]]
    if len(order) < 2 or row[order[1]] < EPSILON:
        return -1
    return order[0] // 3 * 128 + order[1] // 3


def spectral_comparison(a, b, lag):
    start = max(0, -lag)
    available = len(a) - abs(lag) - FRAME_SIZE
    at = start + np.arange(FRAME_COUNT) * available // (FRAME_COUNT - 1)
    index = at[:, None] + np.arange(FRAME_SIZE)
    x = np.fft.rfft(a[index] * WINDOW)
    y = np.fft.rfft(b[index + lag] * WINDOW)
    ap, bp = abs(x)**2, abs(y)**2
    ah = np.apply_along_axis(landmarks, 1, ap)
    bh = np.apply_along_axis(landmarks, 1, bp)
    overlap = np.count_nonzero((ah == bh) & (ah != -1)) / max(1, np.count_nonzero((ah != -1) | (bh != -1)))
    ap, bp = ap[:, 1:].sum(axis=0), bp[:, 1:].sum(axis=0)

    def normalized(a, weights):
        values = a @ weights
        return values / (sum(values) + EPSILON)

    am, bm = normalized(ap, MEL_WEIGHTS), normalized(bp, MEL_WEIGHTS)
    ac, bc = normalized(ap, CHROMA), normalized(bp, CHROMA)
    distance = np.mean(abs(np.log(am + 1e-8) - np.log(bm + 1e-8)))
    chroma = np.sqrt(ac * bc).sum()
    cross = (x[:, 1:] * y[:, 1:].conj()).sum(axis=0)
    weight = np.sqrt(ap * bp)
    coherence = abs(cross)**2 / (weight + EPSILON)
    pooled = np.bincount(BANDS, weights=coherence) / (np.bincount(BANDS, weights=weight) + EPSILON)
    return [distance, chroma, overlap, *pooled]


def match_features(a, b):
    if min(np.linalg.norm(a.astype(float)), np.linalg.norm(b.astype(float))) / np.sqrt(len(a)) < 1e-4:
        return [], True
    scores = correlations(a, b)
    indices = peaks(scores)
    ratio = min(10, scores[indices[0]] / max(scores[indices[1]] if len(indices) >= 2 else 0, 1e-9))
    segment = np.array([correlations(x, y) for x, y in zip(np.split(a, 4), np.split(b, 4))])
    local = np.array([peaks(s)[0] for s in segment])
    candidates = []
    for index in indices[:3]:
        lag = int(index - MAX_LAG)
        start, end = max(0, -lag), min(len(a), len(a) - lag)
        xx, yy = a[start:end].astype(float), b[start+lag:end+lag].astype(float)
        cuts = np.arange(5) * len(xx) // 4
        levels = 10 * np.log10((np.add.reduceat(yy**2, cuts[:-1]) + 1e-12) /
                               (np.add.reduceat(xx**2, cuts[:-1]) + 1e-12))
        agrees = np.mean((abs(local - index) <= 2) & (segment[np.arange(4), local] >= .35))
        candidates.append((lag, [scores[index], ratio, agrees, segment[:, index].mean(),
                                 *spectral_comparison(a, b, lag), levels.mean(), levels.std()]))
    return candidates, bool(ratio < 1.05 or abs(candidates[0][0]) == MAX_LAG)
