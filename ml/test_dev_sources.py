"""Regression tests for frozen source identity, using only committed metadata."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from dev_sources import ROOT, development_inputs, development_sources

ACQUISITION = Path("scripts/library/sources.json")
PUBLIC = Path("public/audio/manifest.json")
MATCHING = Path("docs/ml/evaluation-matching-v2.json")
PROVENANCE = Path("docs/ml/evaluation-provenance-v2.json")


class DevelopmentInputsTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        for path in (ACQUISITION, PUBLIC, MATCHING, PROVENANCE):
            target = self.root / path
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes((ROOT / path).read_bytes())

    def read(self, path):
        return json.loads((self.root / path).read_text())

    def write(self, path, data):
        (self.root / path).write_text(json.dumps(data))

    def test_manifest_matches_both_frozen_evaluations(self):
        inputs = development_inputs(self.root)
        self.assertEqual(len(inputs), 21)
        self.assertEqual(
            {row["source"] for row, _ in inputs if not row["available"]},
            {"electronic-xedone-inter1", "ambient-rain-street"},
        )

    def test_integrated_public_clips_preserve_acquisition_identity(self):
        originals = {item["id"]: item for item in self.read(ACQUISITION)["items"]}
        public = self.read(PUBLIC)
        public["clips"] = [clip for clip in public["clips"] if clip["id"] not in originals]
        public["clips"].extend(
            {"id": name, "source": {"originalSha256": item["sha256"]}}
            for name, item in originals.items()
        )
        self.write(PUBLIC, public)
        files_by_id = {row["source"]: files for row, files in development_inputs(self.root)}
        for name, item in originals.items():
            with self.subTest(source=name):
                self.assertEqual(files_by_id[name], tuple(item["files"]))

    def test_unexpected_collision_is_rejected(self):
        public = self.read(PUBLIC)
        public["clips"] = [clip for clip in public["clips"] if clip["id"] != "strings-suk-musopen"]
        public["clips"].append({"id": "strings-suk-musopen", "source": {"originalSha256": {}}})
        self.write(PUBLIC, public)
        with self.assertRaisesRegex(ValueError, "source ID collision: strings-suk-musopen"):
            development_inputs(self.root)

    def test_duplicate_public_id_is_rejected(self):
        public = self.read(PUBLIC)
        public["clips"].append(public["clips"][0])
        self.write(PUBLIC, public)
        with self.assertRaisesRegex(ValueError, "Duplicate source ID"):
            development_inputs(self.root)

    def test_original_digest_drift_is_rejected(self):
        originals = self.read(ACQUISITION)
        item = next(item for item in originals["items"] if item["id"] == "strings-suk-musopen")
        item["sha256"]["original.flac"] = "0" * 64
        self.write(ACQUISITION, originals)
        public = self.read(PUBLIC)
        for clip in public["clips"]:
            if clip["id"] == item["id"]:
                clip["source"]["originalSha256"] = item["sha256"]
        self.write(PUBLIC, public)
        with self.assertRaisesRegex(ValueError, "strings-suk-musopen.*evaluation-matching-v2.json: sha256"):
            development_inputs(self.root)

    def test_availability_drift_in_second_evaluation_is_rejected(self):
        report = self.read(PROVENANCE)
        row = next(row for row in report["sources"] if row["source"] == "electronic-xedone-inter1")
        row["available"] = True
        self.write(PROVENANCE, report)
        with self.assertRaisesRegex(ValueError, "electronic-xedone-inter1.*evaluation-provenance-v2.json: available"):
            development_inputs(self.root)

    def test_original_bytes_are_verified_before_decoding(self):
        source = "strings-suk-musopen"
        filename = "original.flac"
        raw = self.root / "raw"
        (raw / source).mkdir(parents=True)
        (raw / source / filename).write_text("different bytes")
        lineage = {
            "source": source, "available": True,
            "sha256": {filename: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"},  # SHA-256 of abc
        }
        with patch("dev_sources.development_inputs", return_value=[(lineage, (filename,))]), \
             patch("dev_sources.excerpt") as decode:
            with self.assertRaisesRegex(ValueError, "SHA-256 mismatch: strings-suk-musopen/original.flac"):
                list(development_sources(raw))
            decode.assert_not_called()
