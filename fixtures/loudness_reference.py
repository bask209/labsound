"""Offline meter reference. Filter state starts at zero at the selected interval."""
import re
import subprocess

import numpy as np
from scipy.signal import lfilter


def k_weight(x, fs):
    # Bilinear shelf and RLB high-pass prototype constants used by libebur128.
    k = np.tan(np.pi * 1681.974450955533 / fs)
    q = .7071752369554196
    vh = 10**(3.999843853973347/20)
    vb = vh**.4996667741545416
    den = 1+k/q+k*k
    b = np.array([vh+vb*k/q+k*k, 2*(k*k-vh), vh-vb*k/q+k*k])/den
    a = [1, 2*(k*k-1)/den, (1-k/q+k*k)/den]
    shelf = lfilter(b, a, x)
    k = np.tan(np.pi * 38.13547087602444 / fs)
    q = .5003270373238773
    den = 1+k/q+k*k
    # RLB numerator has unity first coefficient, including at 48 kHz.
    return lfilter([1., -2., 1.], [1., 2*(k*k-1)/den, (1-k/q+k*k)/den], shelf)


def true_peak(x):
    # Direct convolution at four fractional phases of a zero-extended signal.
    # Unity DC per phase. This is our FIR design, not the Annex 2 example table.
    offsets = np.arange(-48, 49)
    taper = np.kaiser(len(offsets), 10)
    peak = np.max(np.abs(x))
    for phase in (.25, .5, .75):
        h = np.sinc(offsets+phase)*taper
        peak = max(peak, np.max(np.abs(np.convolve(x, h/h.sum(), "full"))))
    return peak


def power_lu(p):
    with np.errstate(divide="ignore"):
        return -.691 + 10*np.log10(p)


def amplitude_db(value):
    return 20*np.log10(max(value, 1e-10))


def meter(x, fs, channels):
    # Cases use identical channels with unit energy weights. Filter once in float64.
    x = x.astype(np.float64)
    energy = channels * k_weight(x, fs)**2
    integral = np.r_[0., np.cumsum(energy)]
    def windows(seconds, step):
        length = round(seconds*fs)
        start = np.arange(0, len(x)-length+1, round(step*fs))
        return np.maximum(0., integral[start+length]-integral[start])/length
    blocks = windows(.4, .1)
    absolute = blocks[power_lu(blocks) > -70]
    integrated = None
    if absolute.size:
        selected = absolute[absolute > absolute.mean()/10]
        integrated = float(power_lu(selected.mean()))
    short = windows(3, .1)
    def maximum(p):
        return float(power_lu(p.max())) if p.size and p.max() > 0 else None
    return dict(integratedLufs=integrated, momentaryMaxLufs=maximum(blocks),
                shortTermMaxLufs=maximum(short), samplePeakDbfs=amplitude_db(abs(x).max()),
                truePeakDbtp=amplitude_db(true_peak(x)))


def ffmpeg_meter(x, fs, channels):
    pcm = np.repeat(x[:,None], channels, axis=1).astype("<f4").tobytes()
    cmd = ["ffmpeg", "-nostdin", "-hide_banner", "-nostats", "-threads", "1", "-filter_threads", "1",
           "-f", "f32le", "-ar", str(fs), "-ac", str(channels), "-i", "pipe:0",
           "-af", "ebur128=peak=true:dualmono=false:framelog=verbose", "-threads", "1", "-f", "null", "-"]
    result = subprocess.run(cmd, input=pcm, capture_output=True, check=True)
    summary = result.stderr.decode().rsplit("Summary:", 1)[1]
    def reading(key, unit):
        return float(re.search(rf"\b{key}:\s+([-+\d.inf]+) {unit}", summary)[1])
    return dict(integratedLufs=reading("I", "LUFS"), truePeakDbtp=max(-200, reading("Peak", "dBFS")),
                lraLu=reading("LRA", "LU"))


def synth(fs, hz, phase, segments, ramp_ms):
    levels = np.concatenate([np.full(round(duration*fs), level) for duration,level in segments])
    t = np.arange(len(levels), dtype=np.float64)
    envelope = 10**(levels/20)
    n = round(fs*ramp_ms/1000)
    if n:
        ramp = .5-.5*np.cos(np.pi*np.arange(n)/n)
        envelope[:n] *= ramp
        envelope[-n:] *= ramp[::-1]
    return (envelope * np.sin((2*np.pi*hz/fs)*t+phase)).astype(np.float32)


def loudness_cases():
    version = subprocess.check_output(["ffmpeg", "-version"], text=True).splitlines()[0].split()[2]
    cases = []
    for case, level in ((1, -23), (2, -33)):
        for fs in (44100, 48000, 96000):
            for channels in (1, 2):
                cases.append((f"tech3341-{case}-{fs}-{channels}ch", fs, channels, 1000, 0.,
                              [(20, level)], 0, None))
    cases.extend([
        ("two-loudness-plateaux", 48000, 2, 1000, 0., [(12,-29), (12,-19)], 0, None),
        ("absolute-relative-gates", 48000, 2, 1000, 0., [(4,-75), (4,-41), (4,-20)], 0, None),
        ("range-restarts-filters", 44100, 1, 500, 0., [(1,-6), (4,-30), (1,-6)], 0, [44100,220500]),
        ("intersample-quarter-rate", 48000, 1, 12000, np.pi/4, [(4,-1)], 10, None),
        ("below-absolute-gate", 48000, 1, 1000, 0., [(4,-80)], 0, None),
        ("incomplete-block", 48000, 1, 1000, 0., [(.3,-23)], 0, None),
    ])
    for label, fs, channels, hz, phase, segments, ramp, selected in cases:
        x = synth(fs, hz, phase, segments, ramp)
        start,end = selected or (0,len(x))
        expected = meter(x[start:end], fs, channels)
        ff = ffmpeg_meter(x[start:end], fs, channels)
        lu = expected["integratedLufs"]
        # Console summary is rounded to tenths; prolonged gated/short inputs use a sentinel.
        ff_lu_tol, ff_tp_tol = .10, .15
        assert abs(ff["integratedLufs"] - (-70 if lu is None else lu)) <= ff_lu_tol, (label, ff, expected)
        assert abs(ff["truePeakDbtp"] - expected["truePeakDbtp"]) <= ff_tp_tol, (label, ff, expected)
        # Steady 20 s tones have identical 10th/95th percentile short-term levels.
        lra = None
        if label.startswith("tech3341"):
            lra = 0
            nominal = segments[0][1] - (10*np.log10(2) if channels == 1 else 0)
            assert abs(lu-nominal) <= .1, (label, ff, expected)
        if label == "two-loudness-plateaux":
            # Both 12-second plateaux survive the LRA relative gate (-20 LU);
            # the 10th and 95th percentiles fall inside their steady interiors.
            lra = 10
        if lra is not None:
            assert abs(ff["lraLu"]-lra) <= .1, (label, ff, expected)
        yield dict(id=label, fs=fs, channels=channels, hz=hz, phase=phase, segments=segments,
                   rampMs=ramp, range=selected, expected=expected, lraLu=lra,
                   ffmpeg=ff, ffmpegVersion=version, ffLuTol=ff_lu_tol, ffTpTol=ff_tp_tol,
                   luTol=.10, tpTol=.30, samplePeakTol=.0001, indexTol=0)
