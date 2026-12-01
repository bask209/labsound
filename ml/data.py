"""Build source-disjoint local excerpts and known transformations in memory."""
import hashlib
import json
from pathlib import Path
import subprocess

import numpy as np
import soundfile as sf
from scipy import signal

ROOT = Path(__file__).resolve().parents[1]
RATE = 48000
SPLITS = {
    "train": ["brushed-cymbals", "plucked-guitar", "guitar-spanish-chords-08",
              "sweep-tones", "strings-suk-musopen", "orchestra-figaro-musopen",
              "trumpet-figaro-stem", "electronic-xedone-inter1"],
    "validation": ["castanets-transients", "jazz-trio", "jazz-revolution-void", "harpsichord-scarlatti-k10"],
    "test": ["piano-nocturne", "piano-bach-ishizaka", "choir-pad", "synth-pulse", "ambient-rain-street"],
}
CODECS = [
    ("mp3", "libmp3lame", "mp3", bitrate) for bitrate in (64, 128, 320)
] + [
    ("aac", "aac", "m4a", bitrate) for bitrate in (64, 128, 256)
] + [
    ("opus", "libopus", "opus", bitrate) for bitrate in (48, 96, 192)
] + [
    ("vorbis", "libvorbis", "ogg", bitrate) for bitrate in (64, 112, 192)
]


def file_hash(path):
    with path.open("rb") as file:
        return hashlib.file_digest(file, "sha256").hexdigest()


def load_sources(dataset):
    public = ROOT / "public/audio"
    clips = json.loads((public / "manifest.json").read_text())["clips"]
    real = json.loads((dataset / "MANIFEST.json").read_text())["items"]
    entries = {m["id"]: (public / m["id"] / "master.flac", m["author"], m["license"], m["sourceUrl"], None)
               for m in clips}
    for m in real:
        if m.get("ok") and m["license"] in {"CC0-1.0", "CC-BY-3.0", "PD (Musopen recording)"}:
            entries[m["id"]] = (dataset / m["id"] / "source.flac", m["author"], m["license"], m["url"], m["sha256"])
    for split, ids in SPLITS.items():
        for source_id in ids:
            if source_id not in entries:
                raise ValueError(f"Required audited source missing from manifest: {source_id}")
            path, author, license_name, origin, download_hash = entries[source_id]
            with sf.SoundFile(path) as file:
                rate = file.samplerate
                # Middle excerpt avoids initial silence and excludes padded tails on short clips.
                offset = max(0, min(8 * rate, (len(file) - 9 * rate) // 2))
                file.seek(offset)
                pcm = file.read(9 * rate, dtype="float32", always_2d=True)
            if pcm.shape[1] not in (1, 2) or len(pcm) < 5 * rate:
                raise ValueError(f"Insufficient stereo/mono PCM for {source_id}: {pcm.shape}, {rate}")
            if rate != RATE:
                pcm = convert(pcm, rate, RATE)
            yield split, source_id, pcm, dict(
                id=source_id, split=split, author=author, license=license_name, origin=origin,
                sha256=file_hash(path), downloadSha256=download_hash, sourceSampleRate=rate,
                excerptStartFrame=offset, excerptFrames=len(pcm), excerptSampleRate=RATE,
                preparation="Local audited catalog FLAC or dataset source.flac; optional polyphase SRC.",
            )


def convert(pcm, original, target):
    from math import gcd
    divisor = gcd(original, target)
    return signal.resample_poly(pcm, target // divisor, original // divisor, axis=0)


def ffmpeg(args, pcm=None):
    command = ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-threads", "1", "-filter_threads", "1"]
    return subprocess.run(command + args, input=pcm, check=True, stdout=subprocess.PIPE).stdout


def codecs(pcm, rate, directory, only=None):
    for name, encoder, extension, bitrate in CODECS:
        variant = f"{name}-{bitrate}"
        if (rate != RATE and name == "opus") or (only is not None and variant not in only):
            continue
        output = directory / f"variant.{extension}"
        ffmpeg(["-y", "-f", "f32le", "-ar", str(rate), "-ac", str(pcm.shape[1]), "-i", "pipe:0",
                "-c:a", encoder, "-b:a", f"{bitrate}k", "-threads", "1", str(output)],
               pcm.astype("<f4", copy=False).tobytes())
        raw = ffmpeg(["-i", str(output), "-f", "f32le", "pipe:1"])
        decoded = np.frombuffer(raw, "<f4").reshape(-1, pcm.shape[1])
        if len(decoded) < len(pcm):
            raise RuntimeError(f"Unexpected short decode for {name}: {len(decoded)} < {len(pcm)}")
        yield variant, decoded[:len(pcm)]


def filter_low(pcm, rate, cutoff, order):
    return signal.sosfiltfilt(signal.butter(order, cutoff, fs=rate, output="sos"), pcm, axis=0).astype(np.float32)


def transformed_matching(pcm, directory, rng):
    # Preserve surrounding signal during encoding, then select known PCM correspondence.
    def pair(name, value, lag=0, master=False, rate=RATE, ambiguous=False):
        start = rate // 2
        return name, value[start-lag:start-lag+4*rate], rate, lag / rate, master, ambiguous

    for name, decoded in codecs(pcm[:5*RATE], RATE, directory):
        yield pair(name, decoded)
    for name, db, lag in [("gain-plus-trim", 12, 2976), ("gain-minus-trim", -12, -11136)]:
        yield pair(name, np.clip(pcm * 10**(db/20), -1., 1.).astype(np.float32), lag, master=db > 0 and
                   bool(np.max(abs(pcm)) * 10**(db/20) > 1.))
    yield pair("polarity", -pcm, 4176)
    yield pair("resampled-44100", convert(pcm, RATE, 44100), -3969, rate=44100)
    yield pair("noise-25db", (pcm + rng.normal(0, np.std(pcm) * 10**(-25/20), pcm.shape)).astype(np.float32), 12288)
    eq = (0.48 * pcm + 0.5 * filter_low(pcm, RATE, 340, 2)).astype(np.float32)
    yield pair("eq", eq, -2592, True)
    limiter = np.clip(pcm * 2, -.30, .30).astype(np.float32)
    yield pair("limiter", limiter, 1008, True)
    envelope = np.sqrt(signal.sosfilt(signal.butter(1, 16, fs=RATE, output="sos"), pcm.astype(float)**2, axis=0).clip(0))
    compression = pcm / np.maximum(1., envelope / .035)**.6
    yield pair("compression", compression.astype(np.float32), -528, True)
    if pcm.shape[1] == 2:
        yield pair("channel-swap", pcm[:, ::-1], 1632, True)
    drift = convert(pcm, 2000, 2001)
    yield pair("drift-500ppm", drift, master=False, ambiguous=True)
