# Sealed final evaluation v1: result (run once, 2026-12-03)

Opus ran this as custodian, following [FROZEN_EVALUATION.md](FROZEN_EVALUATION.md). The set is described in [SEALED_TEST_SET.md](SEALED_TEST_SET.md). The models must not change in response to these numbers; any later change needs a new sealed set.

- **Code:** frozen commit `72ac10dcb96364065fd0a17f9a67328e5db93c00`, clean worktree.
- **Weights evaluated:** these equal the files shipped in `public/models/`.

  | File | SHA-256 |
  | --- | --- |
  | matching-v2 | `18bb6230f45d0363f246a97e30285d03fe13d37b2a2343bdc6aa68be7465d241` |
  | provenance-v2 | `90296e29e6f271c6956195c4e57d45842b05191fa1013aa744ff03ba035b0aa7` |

- **Inputs:** all four plaintext SHA-256 values matched the commitment of 2026-12-02 before the run.
- **Sessions:** `allemande` (L and R files), `korsoff-1911`, `cylinder-1897`. The sensitivity panel excludes `allemande`, which may share a performer with the library's BWV 1001.
- **Bootstrap:** 1,000 replicates over sessions, seeded.
- **Full report:** `sealed-evaluation.json`, SHA-256 `910de6ad86976e8e48336e3b3aebfeb2ca4c626ef1793e7bf10906d9d79e7ee2`. It stays with the custodian under `fixtures/sealed-v1/`, which is git-ignored. The decrypted audio was deleted after the run.

## Results

Recall counts abstentions as misses. Brackets give the 95% session-bootstrap interval. With three sessions, an interval that collapses to one value means every session had the same outcome; it does not mean the value is certain.

### Matching (72 generated pairs; 52 should match)
| Method | Precision | Recall | False-match rate | Abstention |
|---|---|---|---|---|
| v1 DSP | 75.0% | 46.2% | 40.0% | 22.2% |
| v1 Lab DSP | 85.7% | 46.2% | 20.0% | 11.1% |
| v1 model | 62.5% [55.6–71.4] | 38.5% | 40.0% | 51.4% |
| **v2** | **100%** | **100%** | **0%** | 22.2% |
| v2 + advisory threshold | 100% | 98.1% [96.2–100] | 0% | 23.6% [22.2–25.0] |

Without `allemande` (34 pairs), v2 gives 100% precision, 100% recall, 0% false matches and 23.5% abstention.

### Provenance (84 known lossy transcodes, 56 clean controls)
| Model | Precision | Recall | False-alarm rate | Abstention |
|---|---|---|---|---|
| v1 | 94.6% [90.5–100] (35/37) | 41.7% [28.6–46.4] | 3.6% [0–7.1] (2/56) | 45.0% [32.4–57.1] |
| **v2** | **100%** (42/42) | **50.0% [33.3–69.8]** | **0%** (0/56) | 49.3% [27.6–68.6] |

Without `allemande`, v2 has 28 true positives, 0 false positives and 1 missed transcode, giving 66.7% recall [57.1–76.2] and 30.0% abstention. Across all three sessions, v2 made one wrong call: it missed one transcode on the 1897 cylinder.

## Reading
- These sealed results agree with the development validation: v2 precision 93.9% and v2 matching precision 100%. The v2 improvements over v1 hold on material the models never saw: a modern multi-microphone take, a 1911 shellac transfer and an 1897 wax cylinder.
- Provenance v2 is a cautious detector. When it says "signs of past lossy encoding" it was right every time here, but it abstains on about half of the files and finds only half of the known transcodes. The Lab must keep presenting "no verdict" as no verdict, never as "clean".
- Three independent sessions cannot characterise error rates for the general population of recordings. Do not quote these numbers as accuracy on arbitrary music.
