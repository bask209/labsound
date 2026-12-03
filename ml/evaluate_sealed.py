"""Evaluate frozen LabSound models on independently supplied plain lossless recordings."""
import argparse
import json
import subprocess
import tempfile
from pathlib import Path

import soundfile as sf

from data import RATE, ROOT, convert, file_hash
from dev_sources import excerpt
from models import SEED
import train_recording_matching as matching
import train_recording_provenance as provenance

SUFFIXES = {".aif", ".aiff", ".flac", ".wav", ".wave"}
ASSETS = ("matching-v1", "matching-v2", "provenance-v1", "provenance-v2")


def load_model(name):
    return json.loads((ROOT / "public/models" / f"{name}.json").read_text())


def source_audio(path):
    with sf.SoundFile(path) as file:
        rate = file.samplerate
        if file.channels not in (1, 2) or not 4 <= len(file) / rate <= 600:
            raise ValueError(f"{path.name}: expected mono/stereo and 4–600 seconds")
        if file.subtype not in {"PCM_S8", "PCM_U8", "PCM_16", "PCM_24", "PCM_32", "FLOAT", "DOUBLE"}:
            raise ValueError(f"{path.name}: expected uncompressed or lossless PCM")
        pcm = file.read(dtype="float32", always_2d=True)
    return convert(pcm, rate, RATE) if rate != RATE else pcm


def summaries(rows_match, rows_provenance):
    return {
        "matching": matching.evaluate(rows_match),
        "provenance": {
            method: provenance.metrics(rows_provenance, [row[method] for row in rows_provenance])
            for method in ("v1", "v2")
        },
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True, help="Directory of plain WAV, AIFF or FLAC masters")
    parser.add_argument("--output", type=Path, default=Path("sealed-evaluation.json"))
    parser.add_argument("--sessions", type=Path, help="JSON object mapping every input basename to its recording session")
    parser.add_argument("--exclude-session", action="append", default=[], help="Session to omit in a sensitivity analysis")
    args = parser.parse_args()
    if not args.input.is_dir():
        parser.error("--input must be a directory")
    if args.output.exists():
        parser.error("--output already exists")
    files = sorted(path for path in args.input.iterdir() if path.is_file() and path.suffix.lower() in SUFFIXES)
    names = {path.name for path in files}
    sessions = {name: name for name in names} if args.sessions is None else json.loads(args.sessions.read_text())
    if (not isinstance(sessions, dict) or set(sessions) != names or
            any(not isinstance(value, str) or not value for value in sessions.values())):
        parser.error("--sessions must assign every audio file to a nonempty session")
    unique_sessions = set(sessions.values())
    if len(unique_sessions) < 2:
        parser.error("provide at least two independent sessions")
    if not set(args.exclude_session) <= unique_sessions or not unique_sessions - set(args.exclude_session):
        parser.error("sensitivity exclusions must identify sessions and leave at least one")

    sources = [dict(source=path.name, session=sessions[path.name], split="sealed",
                    durationSeconds=sf.info(path).duration, sha256=file_hash(path)) for path in files]
    match_model = load_model("matching-v2")
    prov_model = load_model("provenance-v2")
    with tempfile.TemporaryDirectory(prefix="labsound-frozen-") as directory:
        tmp = Path(directory)
        with matching.MatchingRunner(tmp) as runner:
            rows_match = matching.collect([(row, excerpt(path)) for row, path in zip(sources, files)], runner)
        rows = provenance.collect(((row, source_audio(path)) for row, path in zip(sources, files)), tmp, True)
    matching.apply_calibration(rows_match, lambda x: provenance.exported_predict(match_model["predictor"], x),
                               match_model["threshold"])
    prov_report = provenance.evaluate(rows, prov_model)
    rows_provenance = [row for cases in prov_report["bySource"].values() for row in cases]
    report = dict(
        seed=SEED, bootstrap=dict(unit="recording session", replicates=1000, confidenceLevel=.95),
        ffmpeg=subprocess.check_output(["ffmpeg", "-version"], text=True).splitlines()[0],
        assets={name: file_hash(ROOT / "public/models" / f"{name}.json") for name in ASSETS},
        methods=dict(matching=match_model["method"], provenance=prov_model["method"]),
        matchingOffsetToleranceSeconds=matching.TOLERANCE,
        matchingAdvisoryThreshold=match_model["threshold"],
        provenanceThresholds=prov_model["thresholds"], provenanceMinimumCoverage=prov_model["minimumCoverage"],
        sources=sources, overall=summaries(rows_match, rows_provenance),
        bySource={
            name: summaries([r for r in rows_match if r["source"] == name], cases)
            | {"provenanceCases": cases} for name, cases in prov_report["bySource"].items()
        },
        bySession={
            session: summaries([r for r in rows_match if r["session"] == session],
                               [r for r in rows_provenance if r["session"] == session])
            for session in sorted(unique_sessions)
        },
    )
    if args.exclude_session:
        report["sensitivity"] = dict(excludedSessions=args.exclude_session, **summaries(
            [r for r in rows_match if r["session"] not in args.exclude_session and
             r["candidateSession"] not in args.exclude_session],
            [r for r in rows_provenance if r["session"] not in args.exclude_session],
        ))
    with args.output.open("x") as output:
        json.dump(report, output, allow_nan=False, indent=2)
        output.write("\n")
    print(f"Wrote {args.output} for {len(files)} files from {len(unique_sessions)} independent sessions")


if __name__ == "__main__":
    main()
