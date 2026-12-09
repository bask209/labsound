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
| v1 model | 62.5% [55.6–71.4] | 38.5% | 40.0% | 51.4% [47.2–55.6] |
| **v2** | **100%** | **100%** | **0%** | 22.2% |
| v2 + advisory threshold | 100% | 98.1% [96.2–100] | 0% | 23.6% [22.2–25.0] |

Without `allemande`, two sessions remain: 34 pairs, 26 of them expected matches. v2 gives 100% precision, 100% recall and 23.5% abstention. Filtering removes every unrelated-recording pair, so the 0/8 false matches in this panel cover only the other refusal conditions. This panel cannot show how v2 performs against unrelated recordings.

### Provenance (84 known lossy transcodes, 56 controls with no lossy encode added by the evaluator)
| Model | Precision | Recall | False-alarm rate | Abstention |
|---|---|---|---|---|
| v1 | 94.6% [90.5–100] (35/37) | 41.7% [28.6–46.4] | 3.6% [0–7.1] (2/56) | 45.0% [32.4–57.1] |
| **v2** | **100%** (42/42) | **50.0% [33.3–69.8]** | **0%** (0/56) | 49.3% [27.6–68.6] |

Across the 84 transcodes, v2 flagged 42, returned "no evidence" on 1 (cylinder, AAC 256) and abstained on 41. All 42 that were not flagged count as missed detections. On the 56 controls it returned 28 "no evidence" and 28 abstentions, with no false alarms. A control means only that the evaluator added no lossy encode; the earlier history of a historical transfer is unknown.

Without `allemande`, 70 cases remain (42 transcodes, 28 controls). v2 flagged 28 of the 42 transcodes, returned "no evidence" on 1 and abstained on 13, giving 66.7% recall [57.1–76.2]. It raised no false alarms on the 28 controls, and overall abstention was 30.0%.

## Reading
- **Pooled observations.** These figures pool four files from three sessions, and the two Allemande microphone files supply half the cases. The improvements over v1 are not uniform: provenance recall fell on Allemande, from 19/42 with v1 to 14/42 with v2, and rose on the two historical transfers. Matching DSP recovered all 52 expected offsets. The advisory threshold would keep 51 of the 52.
- **Development figures are separate evidence.** On the six validation sessions, v2 provenance precision was 93.9%; see [the development evaluation](evaluation-provenance-v2.json).
- **Independence.** The sealed material shares no recording or session with development. Performer independence is unresolved, because the Allemande violinist may also play on the BWV 1001 validation recording; the sensitivity panel was declared in advance for that reason. The inputs were named publicly before training. This supports held-out audio, not developers who were blind to the names.
- **Custodian attestations.** The clean checkout, hash verification before the run, single execution and deletion of the plaintext are the custodian's statements. The JSON records the hashes and outcomes.
- **Product meaning.** Provenance v2 is a cautious detector. Every "signs of past lossy encoding" call here was correct, but it gave no verdict on about half of the files and flagged half of the known transcodes. The Lab must keep presenting "no verdict" as no verdict, never as "clean".
- **Scope.** Three sessions cannot characterise error rates for recordings in general. Do not quote these numbers as accuracy on arbitrary music.
- **Review.** Astra reviewed this record in [A10](../review/ASTRA_A10.md). That review independently recomputed all 252 point rates and their intervals from the saved cases.
