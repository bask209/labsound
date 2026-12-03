"""Development sources and fixed source/session partition for phase 3."""
import json
from pathlib import Path

import numpy as np
from data import ROOT, RATE, convert, file_hash
from scipy import signal
import soundfile as sf

SPLITS = {
    "train": [
        "brushed-cymbals", "plucked-guitar", "sweep-tones", "choir-pad", "piano-nocturne",
        "guitar-spanish-chords-08", "strings-suk-musopen", "orchestra-figaro-musopen",
        "trumpet-figaro-stem", "flute-figaro-stem", "jazz-revolution-void",
        "tango-de-nava-1907", "harpsichord-scarlatti-k10",
    ],
    "validation": [
        "castanets-transients", "jazz-trio", "synth-pulse", "piano-bach-ishizaka",
        "electronic-xedone-inter1", "ambient-rain-street", "violin-bach-bwv1001",
        "voice-clark-belmont-1913",
    ],
}
FIGARO = {"orchestra-figaro-musopen", "trumpet-figaro-stem", "flute-figaro-stem"}


def excerpt(path, max_seconds=18):
    with sf.SoundFile(path) as file:
        rate = file.samplerate
        frames = min(len(file), max_seconds * rate)
        file.seek(min(rate * 8, (len(file) - frames) // 2))
        pcm = file.read(frames, dtype="float32", always_2d=True)
    if not 1 <= pcm.shape[1] <= 2:
        raise ValueError(f"Unsupported layout for development excerpt: {path}")
    return convert(pcm, rate, RATE) if rate != RATE else pcm


def development_sources(raw: Path):
    catalog = ROOT / "public/audio"
    originals = json.loads((ROOT / "scripts/library/sources.json").read_text())["items"]
    synthetic = json.loads((catalog / "manifest.json").read_text())["clips"]
    entries = {x["id"]: x for x in originals + synthetic}
    assert set(entries) == set(sum(SPLITS.values(), []))
    for split, ids in SPLITS.items():
        for name in ids:
            item = entries[name]
            session = "figaro-musopen" if name in FIGARO else name
            synthetic_source = "files" not in item
            paths = ([catalog / name / "master.flac"] if synthetic_source else
                     [next((p for p in [raw / name / f, raw / f] if p.is_file()), raw / name / f)
                      for f in item["files"]])
            present = all(p.is_file() and p.stat().st_size > 0 for p in paths)
            verified = synthetic_source or all(item["sha256"].get(f) for f in item["files"])
            available = present and verified
            hashes = {p.name: file_hash(p) for p in paths} if available else {}
            if available and not synthetic_source:
                for p, f in zip(paths, item["files"]):
                    if item["sha256"][f] != hashes[p.name]:
                        raise ValueError(f"SHA-256 mismatch: {name}/{f}")
            lineage = dict(source=name, session=session, split=split, available=available,
                           license=item["license"], origin=item.get("source") or item.get("sourceUrl"),
                           performer=item.get("performer") or item.get("author"), sha256=hashes)
            if not available:
                lineage["reason"] = "missing-file" if not present else "no-audited-sha256"
                yield lineage, None
                continue
            decoded = [excerpt(p) for p in paths]
            size = min(map(len, decoded))
            pcm = np.column_stack([p[:size] for p in decoded])
            if pcm.shape[1] not in (1, 2):
                raise ValueError(f"Unsupported combined layout: {name}")
            yield lineage, pcm


def restored(pcm, rate):
    # Bound the restoration STFT workspace for long evaluation masters.
    block = 30 * rate
    if len(pcm) > block:
        output = np.empty_like(pcm)
        context = rate
        for start in range(0, len(pcm), block):
            end = min(len(pcm), start + block)
            first = max(0, start - context)
            filtered = restored_block(pcm[first:min(len(pcm), end + context)], rate)
            output[start:end] = filtered[start - first:end - first]
        return output
    return restored_block(pcm, rate)


def restored_block(pcm, rate):
    clean = signal.sosfiltfilt(signal.butter(2, [95, 10700], btype="bandpass", fs=rate, output="sos"), pcm, axis=0)
    frequency, _, transformed = signal.stft(clean.T, rate, nperseg=512)
    power = np.abs(transformed)
    floor = np.quantile(power, .24, axis=-1, keepdims=True)
    shaped = np.maximum(.22, 1 - 1.4 * floor / np.maximum(power, 1e-8))
    shaped[:, frequency > 8000] *= .72
    _, filtered = signal.istft(shaped * transformed, rate, nperseg=512)
    return filtered.T[:len(pcm)].astype(np.float32)


def browser_codecs(pcm, rate, tmp):
    """The browser WASM encoder builds exercised through the library's Node entry."""
    import subprocess
    from data import ffmpeg
    payload = tmp / "wasm-input.f32"
    payload.write_bytes(pcm.astype("<f4", copy=False).tobytes())
    for name in ("mp3", "ogg"):
        target = tmp / f"wasm-audio.{name}"
        subprocess.run(["node", str(ROOT / "ml/wasm-encode.mjs"), str(payload), str(rate),
                        str(pcm.shape[1]), name, str(target)], check=True)
        data = ffmpeg(["-i", str(target), "-f", "f32le", "pipe:1"])
        decoded = np.frombuffer(data, "<f4").reshape(-1, pcm.shape[1])
        if len(decoded) < len(pcm) * .99:
            raise ValueError(f"WASM {name} produced a short decode")
        yield f"wasm-{name}", decoded[:len(pcm)]
