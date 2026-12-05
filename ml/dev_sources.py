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
SYNTHETIC = {
    "brushed-cymbals", "plucked-guitar", "sweep-tones", "choir-pad", "piano-nocturne",
    "castanets-transients", "jazz-trio", "synth-pulse",
}
FROZEN_EXCLUDED = {"electronic-xedone-inter1", "ambient-rain-street"}


def excerpt(path, max_seconds=18):
    with sf.SoundFile(path) as file:
        rate = file.samplerate
        frames = min(len(file), max_seconds * rate)
        file.seek(min(rate * 8, (len(file) - frames) // 2))
        pcm = file.read(frames, dtype="float32", always_2d=True)
    if not 1 <= pcm.shape[1] <= 2:
        raise ValueError(f"Unsupported layout for development excerpt: {path}")
    return convert(pcm, rate, RATE) if rate != RATE else pcm


def indexed_sources(path, key):
    rows = json.loads(path.read_text())[key]
    by_id = {row["id"]: row for row in rows}
    if len(by_id) != len(rows):
        raise ValueError(f"Duplicate source ID in {path}")
    return by_id


def development_inputs(root=ROOT):
    """Resolve frozen lineage and acquisition filenames without reading audio."""
    originals = indexed_sources(root / "scripts/library/sources.json", "items")
    public = indexed_sources(root / "public/audio/manifest.json", "clips")
    frozen = {name for ids in SPLITS.values() for name in ids}
    for name in originals.keys() & public.keys():
        if name in SYNTHETIC or public[name].get("source", {}).get("originalSha256") != originals[name]["sha256"]:
            raise ValueError(f"Unexpected public/acquisition source ID collision: {name}")
    if set(originals) != frozen - SYNTHETIC or not SYNTHETIC <= public.keys() <= frozen:
        raise ValueError("Source IDs differ from the frozen development splits")

    inputs = []
    for split, ids in SPLITS.items():
        for name in ids:
            item = originals[name] if name in originals else public[name]
            available = name not in FROZEN_EXCLUDED
            files = tuple(item["files"]) if name in originals else ()
            hashes = {}
            if available and name in SYNTHETIC:
                master = next(v for v in item["variants"] if v["id"] == "flac")
                if master["url"] != f"/audio/{name}/master.flac":
                    raise ValueError(f"Unexpected synthetic master URL: {name}")
                hashes["master.flac"] = master["sha256"]
            elif available:
                hashes = {Path(f).name: item["sha256"].get(f) for f in files}
                if len(hashes) != len(files) or not hashes or not all(hashes.values()):
                    raise ValueError(f"Missing or ambiguous original SHA-256: {name}")
            lineage = dict(source=name, session="figaro-musopen" if name in FIGARO else name,
                           split=split, available=available,
                           license=item["license"], origin=item.get("source") or item.get("sourceUrl"),
                           performer=item.get("performer") or item.get("author"), sha256=hashes)
            if not available:
                lineage["reason"] = "no-audited-sha256"
            inputs.append((lineage, files))

    fields = ("source", "session", "split", "available", "sha256", "reason")
    for model in ("matching", "provenance"):
        path = root / f"docs/ml/evaluation-{model}-v2.json"
        recorded = json.loads(path.read_text())["sources"]
        if len(recorded) != len(inputs):
            raise ValueError(f"Source count differs from {path.name}")
        for (lineage, _), expected in zip(inputs, recorded):
            changed = [key for key in fields if lineage.get(key) != expected.get(key)]
            if changed:
                raise ValueError(f"{lineage['source']} differs from {path.name}: {', '.join(changed)}")
    return inputs


def development_sources(raw: Path):
    catalog = ROOT / "public/audio"
    verified = []
    for lineage, files in development_inputs():
        name = lineage["source"]
        paths = []
        if lineage["available"]:
            for filename in files or ("master.flac",):
                if name in SYNTHETIC:
                    path = catalog / name / filename
                else:
                    path = raw / name / filename
                    if not path.is_file():
                        path = raw / filename
                if not path.is_file():
                    raise ValueError(f"Missing frozen input: {name}/{filename} ({path})")
                if file_hash(path) != lineage["sha256"][path.name]:
                    raise ValueError(f"SHA-256 mismatch: {name}/{filename}")
                paths.append(path)
        verified.append((lineage, paths))

    for lineage, paths in verified:
        if not paths:
            yield lineage, None
            continue
        decoded = [excerpt(path) for path in paths]
        size = min(map(len, decoded))
        pcm = np.column_stack([p[:size] for p in decoded])
        if pcm.shape[1] not in (1, 2):
            raise ValueError(f"Unsupported combined layout: {lineage['source']}")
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
