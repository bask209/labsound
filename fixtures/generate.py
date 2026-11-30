"""Rebuild LabSound's independent references. Run from any directory."""
import os
import sys
from pathlib import Path

# Bound CPU even if the invoking shell normally enables parallel BLAS.
for var in ("OPENBLAS_NUM_THREADS", "MKL_NUM_THREADS", "OMP_NUM_THREADS", "NUMEXPR_NUM_THREADS"):
    os.environ[var] = "1"
sys.dont_write_bytecode = True

import json
import numpy as np
from scipy import signal, stats

from loudness_reference import loudness_cases
from media_reference import media_cases

ROOT = Path(__file__).resolve().parent
GOLD = ROOT / "golden"
SEED = 20261130
WINDOWS = {"rectangular": "boxcar", "hann": "hann", "hamming": "hamming",
           "blackman": "blackman", "blackman-harris": "blackmanharris", "flattop": "flattop"}


def serialize(x):
    if isinstance(x, np.ndarray):
        return x.tolist()
    if isinstance(x, np.generic):
        return x.item()
    raise TypeError(type(x))


def write_cases(name, cases):
    path = GOLD / (name + ".json")
    records = (json.dumps(case, default=serialize, allow_nan=False, separators=(",", ":")) for case in cases)
    path.write_text("[\n" + ",\n".join(records) + "\n]\n", encoding="utf8")
    print(f"{name}: {len(cases)} fixtures")


def fft_cases():
    rng = np.random.default_rng(SEED)
    for exponent in range(3, 13):
        n = 2**exponent
        re, im = rng.uniform(-1, 1, size=(2, n))
        f32 = exponent % 2 == 0
        if f32:
            re = re.astype(np.float32).astype(np.float64)
        xr, xc = np.fft.fft(re), np.fft.fft(re + 1j * im)
        yield dict(id=f"fft-{n}", f32=f32, re=re, im=im, realRe=xr.real, realIm=xr.imag,
                   complexRe=xc.real, complexIm=xc.imag, absTol=5e-10, inverseTol=5e-12)


def window_cases():
    for name, sci in WINDOWS.items():
        for n in (17, 64):
            for periodic in (False, True):
                w = signal.get_window(sci, n, fftbins=periodic)
                yield dict(id=f"{name}-{n}-periodic-{periodic}", name=name, n=n, periodic=periodic,
                           samples=w, cg=w.mean(), enbw=n*(w@w)/w.sum()**2, absTol=2e-12)


def spectrum_cases():
    n, fs, k = 512, 48000, 83
    t = np.arange(n) / n
    for name, sci in WINDOWS.items():
        w = signal.get_window(sci, n)
        signals = [(f"bin-{amp}", amp*np.sin(2*np.pi*k*t), [k]) for amp in (1., .5)]
        if name in ("rectangular", "hann"):
            signals.append(("half-bin", np.sin(2*np.pi*(k+.5)*t), list(range(k-12, k+14))))
        for label, x, bins in signals:
            a = np.abs(np.fft.rfft(x*w)) / w.sum()
            a[1:-1] *= 2
            db = 20*np.log10(a[bins])
            yield dict(id=f"{name}-{label}", window=name, fs=fs, x=x, bins=bins,
                       freqs=np.array(bins)*fs/n, db=db, dbTol=.01, freqTol=1e-10,
                       scallopingLossDb=-max(db) if label == "half-bin" else None)
    for label, x, bins, db in [
        ("dc", .5*np.ones(n), [0], [20*np.log10(.5)]),
        ("nyquist", (-1.)**np.arange(n), [n//2], [0.]),
        ("default-floor", np.zeros(n), list(range(n//2+1)), [-200.]*(n//2+1)),
    ]:
        yield dict(id=label, window="rectangular", fs=fs, x=x, bins=bins, freqs=np.array(bins)*fs/n,
                   db=db, dbTol=1e-10, freqTol=1e-10, scallopingLossDb=None)


def stft_cases():
    n, hop, fs = 128, 32, 8192
    for label, length in (("impulse", 349), ("chirp", 768), ("short", 35)):
        x = np.zeros(length, dtype=np.float32)
        if label == "impulse":
            x[141] = .625
        elif label == "chirp":
            x[:] = signal.chirp(np.arange(length)/fs, 500, length/fs, 3000, method="linear")
        for center in (False, True):
            padded = np.pad(x, n//2) if center else x
            starts = np.arange(0, len(padded)-n+1, hop)
            w = signal.get_window("hann", n)
            for scaling in ("amplitude", "psd"):
                matrix = []
                for start in starts:
                    mag = np.abs(np.fft.rfft(padded[start:start+n]*w))
                    if scaling == "amplitude":
                        v, factor = mag/w.sum(), 20
                    else:
                        v, factor = mag**2/(fs*(w@w)), 10
                    v[1:-1] *= 2
                    matrix.append(factor*np.log10(np.maximum(v, 10**(-140/factor))))
                rows = np.array(matrix)
                peaks = [int(np.argmax(row)) for row in rows] if label == "chirp" else []
                yield dict(id=f"{label}-{center}-{scaling}", x=x, fs=fs, fftSize=n, hopSize=hop,
                           window="hann", scaling=scaling, center=center, dbFloor=-140,
                           centres=starts+(0 if center else n//2), db=rows.flatten(), peaks=peaks,
                           activeFrames=[i for i,row in enumerate(rows) if np.max(row) > -140],
                           dbTol=.001, indexTol=0)


def fourier_cases():
    for shape in ("sine", "square", "triangle", "sawtooth"):
        n = np.arange(1, 14)
        if shape in ("square", "triangle"):
            n = n[n % 2 == 1]
        if shape == "sine":
            n, coeff = np.array([1]), np.array([1.])
        elif shape == "square":
            coeff = 4/(np.pi*n)
        elif shape == "triangle":
            coeff = 8*(-1.)**((n-1)//2)/(np.pi*n)**2
        else:
            coeff = 2*(-1.)**(n+1)/(np.pi*n)
        for f0 in (300, 1100):
            fs, length = 8000, 81
            # Direct signed real sine series, without phase/amplitude conversion.
            keep = n*f0 <= fs/2
            phase = 2*np.pi*f0/fs * np.outer(np.arange(length), n[keep])
            yield dict(id=f"{shape}-{f0}", shape=shape, harmonics=13, n=n, amp=abs(coeff),
                       phase=np.where(coeff < 0, np.pi, 0.), f0=f0, fs=fs, length=length,
                       samples=np.sin(phase)@coeff[keep], absTol=2e-12)


def quantize_cases():
    for bits in (2, 8, 16, 24, 32):
        scale = 2**(bits-1)
        code_units = np.array([-scale-1., -scale, -1.51, -1.5, -1.49, -.5, 0., .5, 1.49,
                               1.5, scale-1., scale-.5, scale, scale+1.])
        codes = np.clip(np.floor(code_units+.5), -scale, scale-1)
        yield dict(id=f"mid-tread-{bits}", bits=bits, x=code_units/scale, codes=codes.astype(int),
                   y=codes/scale, absTol=0)


def mulberry_words(seed, count):
    mask = (1 << 32) - 1
    for _ in range(count):
        seed = (seed + 0x6D2B79F5) & mask
        t = ((seed ^ (seed >> 15)) * (seed | 1)) & mask
        t ^= (t + ((t ^ (t >> 7)) * (t | 61))) & mask
        yield (t ^ (t >> 14)) & mask


def dither_cases():
    n, bits = 262144, 8
    draws = np.array(list(mulberry_words(SEED, 128))) / 2**32
    # At a zero input, total error is -1,0,+1 with probabilities 1/8,3/4,1/8.
    codes = np.floor(draws[::2]+draws[1::2]-.5)
    return [dict(id="tpdf-zero-8bit", n=n, bits=bits, seed=SEED, mean=0, varianceD=1/6,
                 varianceE=1/4, draws=draws[:8], firstCodes=codes, exactTol=0,
                 meanTol=6*np.sqrt(.25/n), dVarianceTol=6*np.sqrt((1/15-1/36)/n),
                 eVarianceTol=6*np.sqrt((.25-.25**2)/n))]


def resample_cases():
    for src, dst in ((48000, 96000), (96000, 48000), (44100, 48000), (48000, 44100)):
        low = min(src, dst)
        # Crop a coherent central 0.2 s; trailing seven samples force rounding.
        length = round(src*.4)+7
        common = dict(src=src, dst=dst, amplitude=.75, start=round(dst*.1), count=round(dst*.2),
                      length=length, outLength=int(np.floor(length*dst/src+.5)), lengthTol=0)
        for f in (100, 1000, 10000, .4*low, .45*low):
            yield dict(id=f"pass-{src}-{dst}-{int(f)}", **common, inputHz=f,
                       probeHz=f, targetDb=0, dbTol=.01, kind="pass", phaseTolSamples=.02)
        # Coherent DFT bins over 0.2 s. Both the target and its adjacent primary must
        # complete whole cycles, including in the rational-rate conversion.
        stop = [low/2+10, low/2+200, low/2+800]
        if max(src, dst) == 96000:
            stop.extend([30000, 42000])
        for f in stop:
            tone = f if src > dst else src-f
            probe = abs(dst-f) if src > dst else f
            yield dict(id=f"rejection-{src}-{dst}-{int(f)}", **common, inputHz=tone,
                       probeHz=probe, targetDb=-100, dbTol=0, kind="stop", phaseTolSamples=0)


def gain_cases():
    # Equal-frequency tones at -23 and -33 dBFS differ by exactly 10 LU.
    for threshold, common in ((None, 0), (-26, -3)):
        yield dict(id="gain-default" if threshold is None else "gain-headroom", maxTruePeakDbtp=threshold,
                   a="tech3341-1-48000-2ch", b="tech3341-2-48000-2ch",
                   gains=[common,10+common], commonMagnitude=abs(common), dbTol=.10, residualLuTol=.10)


def resample_timing_cases():
    for src,dst in ((44100,48000), (48000,44100), (48000,96000), (96000,48000), (44100,44100)):
        # A time of 50 ms is an integer frame on every grid in this set.
        length = src//10 + 9
        yield dict(id=f"src-time-origin-{src}-{dst}", src=src, dst=dst, length=length,
                   outLength=int(np.floor(length*dst/src+.5)), impulse=src//20, peak=dst//20,
                   indexTol=0, dc=.5, dcTolDb=.01, guard=dst//50)


def align_cases():
    rng = np.random.default_rng(SEED+1)
    n, fs = 8192, 48000
    freq = np.fft.rfftfreq(n)
    # The tapered burst has silent margins for linear shifts; sharp spectral
    # cutoffs precede the time taper. Nyquist energy is negligible.
    spec = np.fft.rfft(rng.standard_normal(n))
    spec[(freq < .012) | (freq > .14)] = 0
    ref = np.fft.irfft(spec) * signal.windows.tukey(n, alpha=.5)
    ref = .5*ref/np.max(abs(ref))
    def store(label, data):
        name = f"align-{label}.f32"
        (GOLD/name).write_bytes(np.asarray(data, dtype="<f4").tobytes())
        return name
    ref_file = store("reference", ref)
    for label, lag, gain, snr in [
        ("late", 87, 1., None), ("early", -43, 1., None), ("invert-gain", 19, -.5, None),
        ("late-fraction", 32.375, .7, None), ("early-fraction", -27.625, 1., 40),
        ("noise20", -12.25, .75, 20),
    ]:
        if int(lag) == lag:
            y = np.roll(ref, int(lag))
            if lag > 0:
                y[:int(lag)] = 0
            else:
                y[int(lag):] = 0
        else:
            y = np.fft.irfft(np.fft.rfft(ref)*np.exp(-2j*np.pi*freq*lag))
        y *= gain
        if snr is not None:
            noise = rng.standard_normal(n)
            y += noise * np.linalg.norm(y)/np.linalg.norm(noise) * 10**(-snr/20)
        yield dict(id=label, ref=ref_file, cand=store(label, y), fs=fs, maxLag=256,
                   lag=lag, gain=gain, snrDb=snr, coarse=int(np.floor(lag+.5)),
                   status="aligned-provenance-unknown", coarseTol=0,
                   fineTol=(1e-6 if int(lag) == lag else .05 if snr != 20 else .12),
                   nullRmsRatioTol=(.11 if snr == 20 else .013 if snr == 40 else .002))
    tone = store("periodic", np.sin(2*np.pi*np.arange(n)/48))
    for label, a, b, status in [
        ("periodic", tone, tone, "uncertain"),
        ("unrelated", ref_file, store("unrelated", rng.standard_normal(n)*.1), "incompatible"),
    ]:
        yield dict(id=label, ref=a, cand=b, fs=fs, maxLag=256, status=status,
                   lag=None, coarse=None, gain=None, snrDb=None, coarseTol=0, fineTol=0, nullRmsRatioTol=0)


def stats_cases():
    grid = [(k,10,.5,.05) for k in range(11)]
    grid += [(15,20,.5,.05), (14,20,.5,.05),
                        (60,100,.5,.05), (50,125,.25,.01), (540,1000,.5,.05),
                        (999,1000,.5,.05), (1000,1000,.5,.1)]
    for k,n,p,alpha in grid:
        ci = stats.binomtest(k,n).proportion_ci(1-alpha, method="exact")
        yield dict(id=f"binomial-{k}-{n}", k=k, n=n, p=p, alpha=alpha, tail=stats.binom.sf(k-1,n,p),
                   ci=[ci.low,ci.high], tailRelTol=5e-11, ciAbsTol=3e-12)


if __name__ == "__main__":
    GOLD.mkdir(exist_ok=True)
    for group, factory in (("fft", fft_cases), ("windows", window_cases), ("spectrum", spectrum_cases),
                           ("stft", stft_cases), ("fourier", fourier_cases), ("quantize", quantize_cases),
                           ("dither", dither_cases), ("resample", resample_cases),
                           ("resample-timing", resample_timing_cases), ("alignment", align_cases),
                           ("stats", stats_cases), ("loudness", loudness_cases), ("gain", gain_cases),
                           ("media", lambda: media_cases(ROOT/"media"))):
        write_cases(group, list(factory()))
