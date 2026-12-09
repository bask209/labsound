# Phase 3 development sources

Both recording models use these source and session assignments. The eight LabSound
synthetic masters are CC0. The other 13 entries come from the audited real-v2
catalog. [Catalog source records](../../scripts/library/sources.json) give
licences, rights context, original URLs and SHA-256 values. The
[matching evaluation](evaluation-matching-v2.json) and
[provenance evaluation](evaluation-provenance-v2.json) record the hashes of
the inputs actually used.

| Source | Origin | Split | Availability or grouping |
| --- | --- | --- | --- |
| brushed-cymbals | Synthetic | Train | Available |
| plucked-guitar | Synthetic | Train | Available |
| sweep-tones | Synthetic | Train | Available |
| choir-pad | Synthetic | Train | Available |
| piano-nocturne | Synthetic | Train | Available |
| guitar-spanish-chords-08 | Real | Train | Available |
| strings-suk-musopen | Real | Train | Available |
| orchestra-figaro-musopen | Real | Train | Figaro session |
| trumpet-figaro-stem | Real | Train | Figaro session |
| flute-figaro-stem | Real | Train | Figaro session |
| jazz-revolution-void | Real | Train | Available |
| tango-de-nava-1907 | Real | Train | Historical transfer |
| harpsichord-scarlatti-k10 | Real | Train | Available |
| castanets-transients | Synthetic | Validation | Available |
| jazz-trio | Synthetic | Validation | Available |
| synth-pulse | Synthetic | Validation | Available |
| piano-bach-ishizaka | Real | Validation | Available |
| electronic-xedone-inter1 | Real | Validation | Excluded, no audited SHA-256 |
| ambient-rain-street | Real | Validation | Excluded, no audited SHA-256 |
| violin-bach-bwv1001 | Real | Validation | Available |
| voice-clark-belmont-1913 | Real | Validation | Historical transfer |

The development run used 19 recordings spanning 17 sessions, with 13 recordings
from 11 training sessions and six recordings from six validation sessions.
The nine older real excerpts were superseded. Each input contributes up to 18
seconds of PCM starting at up to eight seconds into the original, with 48 kHz
polyphase conversion where needed. The two excluded validation sources reduce
electronic and ambient coverage.

Both evaluations use 1,000 seeded percentile bootstrap replicates, resampling
complete recording sessions with replacement and keeping transformed siblings
together. The intervals describe variability across these sampled sessions.
Degenerate intervals mean each observed session had the same outcome for that
metric. Six validation sessions cannot characterize population-level error rates.
