# Sealed final test set v1 (committed 2026-12-02)

Purpose: a fresh, untouched evaluation set for the phase-3 provenance and matching models (spec/15 §9). It is **not** available to model development. Opus (supervisor) holds it encrypted (AES-256, key outside the repository); it is decrypted once, for a single final evaluation after Sol freezes the model, features and thresholds, with Astra reviewing the run. Any later change to the model after that run requires a new sealed set.

Selection rules: lossless originals; licence verified (CC0 / Public Domain Mark / PD by publication date); no source shares a recording session with anything in training (the Musopen Figaro clarinet stem was removed for that reason); diverse lineage (modern multi-mic studio, 1911 shellac transfer, 1897 wax cylinder).

| File | Source | Licence | SHA-256 (plaintext) |
|---|---|---|---|
| allemande-At2020L04.aiff | archive.org/details/BachAllemanda_18042013 (Raw Tracks/At2020L04.aiff) | CC0 | 3ecf05a3383e7518b6e154b0577a9aefb3b714d2efaf37cddb50efe921a9d477 |
| allemande-At2020R04.aiff | same item, At2020R04.aiff | CC0 | 68ea7fce62679e376e260da9fe9e89da83356e1502af591174701535c37431f8 |
| cylinder-violin-1897.flac | commons File:56,2_Ikke-identificeret_violin-solo.flac (Danish State Library) | CC0 | b7c59c22fa3e74c9834ff7f048910661b852ef668082fdc2996f73342c1c0894 |
| korsoff-1911.wav | archive.org/details/KorsoffLesOiseauxDansLaCharmille | Public Domain Mark 1.0 (published 1911) | 6346fcadf527fa26f969ff28e8078ae784bb7471be0f5117713aafa91138dc7f |

Known limitation: three independent sources is a small set; source-level confidence intervals will be wide and must be reported as such. Possible performer overlap: the Allemande violinist may be the same unnamed violinist as the library's BWV 1001 recording (same uploader, different venue and year); report results with and without it.
Encrypted archive: `fixtures/sealed-v1/sealed-v1.tar.enc` (git-ignored; re-creatable from the public sources and verifiable against the hashes above).
