"""Independent NumPy reference for spectral, temporal and integer PCM clues."""
import numpy as np

from features import hann

SIZE = 2048
COUNT = 128
FLOOR = 1e-20
PROVENANCE_NAMES = [
    "rolloff95Khz", "rolloff999Khz", "edgeKhz", "edgeSpreadKhz", "edgeDropDb", "edgeCoverage",
    "narrowDropDb", "narrowEdgeStability",
    "highBandHoleRate", "highBandFloorDb", "highBandRelativeDb", "highBandFlatness",
    "block120", "block576", "block960", "block1024", "block1152",
    "image16k", "image22k", "image32k", "effectiveBits", "lsbOneFraction",
]


def db(power):
    return 10 * np.log10(np.maximum(FLOOR, power))


def block_modulation(pcm):
    hop = 64
    pcm = pcm[:len(pcm)//hop*hop]
    emphasis = np.pad(np.diff(pcm.astype(float), n=2, axis=0), ((2, 0), (0, 0)))
    energy = (emphasis**2).reshape(-1, hop, pcm.shape[1]).sum(axis=(1, 2))
    log_energy = np.log(np.maximum(1e-12, energy))
    envelope = np.minimum(4, np.r_[0., abs(np.diff(log_energy))])
    phase = 2 * np.pi * np.arange(len(energy))[:, None] * hop / np.array([120, 576, 960, 1024, 1152])
    return abs((envelope - envelope.mean()) @ np.exp(1j * phase)) / len(energy) / (envelope.std() + 1e-12)


def image(power, rate, old):
    axis = int(old / 2 * SIZE / rate + .5)
    k = np.arange(int(700 * SIZE / rate + .5), min(int(2800 * SIZE / rate + .5), len(power) - axis - 1) + 1)
    lo, hi = power[axis-k], power[axis+k]
    return np.sqrt(lo * hi).sum() / (max(lo.sum(), hi.sum()) + FLOOR)


def provenance_features(pcm, codes, rate, bits):
    pcm, codes = pcm[:rate*4], codes[:rate*4]
    window = hann(SIZE)
    starts = np.arange(COUNT) * (len(pcm) - SIZE) // (COUNT - 1)
    frames = pcm[starts[:, None] + np.arange(SIZE)] * window[None, :, None]
    power = (abs(np.fft.rfft(frames, axis=1))**2).mean(axis=2) / (SIZE**2 * .375)
    power[:, 0] = 0
    power[:, 1:-1] *= 2
    count = int(np.ceil(rate / 1000))
    freq = np.arange(SIZE//2 + 1) * rate / SIZE
    bins = np.minimum(count-1, np.floor(freq / 500).astype(int))
    bands = np.array([np.bincount(bins, weights=row, minlength=count) for row in power])
    evidence = db(bands[:, 24:])
    totals = power.sum(axis=1)
    active = totals >= 1e-8
    power, bands, totals = power[active], bands[active], totals[active]
    total_frames = len(totals)
    used = int(np.bitwise_or.reduce(codes, axis=None))
    depth = bits - ((used & -used).bit_length()-1) if used else 0
    ones = (codes & 1).mean()
    block = block_modulation(pcm)
    if not total_frames:
        result = [0.] * 12 + [*block, 0., 0., 0., depth, ones]
        return result, None, evidence, False

    high = bands[:, 24:].sum(axis=1)
    relative = power[:, bins >= 24] / totals[:, None]
    flatness = np.exp(np.log(np.maximum(relative, FLOOR)).mean()) / max(relative.mean(), FLOOR)
    full = rate // 1000
    j = np.arange(10, full - 1)
    left, right = bands[:, j-2] + bands[:, j-1], bands[:, j] + bands[:, j+1]
    drop = np.where(left >= totals[:, None] * 1e-7, db(left / totals[:, None]) - db(right / totals[:, None]), 0)
    peak = np.maximum(0, drop.max(axis=1))
    accepted = peak >= 9
    edges = j[np.argmax(drop, axis=1)][accepted] * 500
    coverage = len(edges) / total_frames
    edge = np.median(edges) if len(edges) else 0
    lower, upper = np.quantile(edges, [.1, .9]) + [-250, 250] if len(edges) else (0, 0)
    cutoff = dict(estimateHz=edge, lowerHz=lower, upperHz=upper, medianDropDb=np.median(peak),
                  frameCoverage=coverage) if coverage >= .5 else None
    narrow_count = rate // 250
    narrow_idx = np.floor(freq / 125).astype(int)
    narrow = np.array([np.bincount(narrow_idx, weights=row, minlength=narrow_count)[:narrow_count] for row in power])
    n = np.arange(7000 // 125, narrow_count - 1)
    a, b = narrow[:, n-2] + narrow[:, n-1], narrow[:, n] + narrow[:, n+1]
    narrow_drop = np.where(a >= totals[:, None] * 1e-8, db(a/totals[:, None]) - db(b/totals[:, None]), 0)
    narrow_peak = np.maximum(0, narrow_drop.max(axis=1))
    narrow_edges = n[np.argmax(narrow_drop, axis=1)][narrow_peak >= 12]
    narrow_stability = (np.count_nonzero(abs(narrow_edges - np.median(narrow_edges)) <= 2) /
                        len(totals)) if len(narrow_edges) else 0
    j = np.arange(20, full - 1)
    neighbor = np.minimum(bands[:, j - 1], bands[:, j + 1])
    hole_sites = neighbor > totals[:, None] * 1e-8
    hole_fraction = np.count_nonzero(hole_sites & (bands[:, j] < neighbor * .1)) / max(1, np.count_nonzero(hole_sites))
    average = power.sum(axis=0)
    rolloff = freq[np.searchsorted(np.cumsum(average), average.sum() * np.array([.95, .999]))] / 1000
    features = [*rolloff, edge / 1000, (upper-lower) / 1000, np.median(peak), coverage,
                np.median(narrow_peak), narrow_stability, hole_fraction,
                np.quantile(db(high), .1), np.median(db(high / totals)), flatness,
                *block, *(image(average, rate, old) for old in [16000, 22050, 32000]), depth, ones]
    return features, cutoff, evidence, total_frames / COUNT >= .65 and depth > 0
