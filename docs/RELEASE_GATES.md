# Release gates (acceptance matrix AC-01 … AC-28)

Status as of 2026-11-30, milestone **M1 vertical slice**. PASS = verified with the evidence listed; PARTIAL = verified for the shipped slice only; NOT STARTED = no claim made and the feature is not advertised; BLOCKED = needs owner/hardware.

| ID | Requirement | Status | Evidence / command | Gaps |
|---|---|---|---|---|
| AC-01 | Free and open | PASS (slice) | LICENSE, NOTICE, THIRD_PARTY_NOTICES.md; no accounts/ads/paywalls in code | SBOM file not yet generated (planned: CycloneDX in CI) |
| AC-02 | CPU-only | PASS (slice) | All builds/tests on 12-core CPU host, no GPU; sample + fixture generation on CPU | ML training (M4) not started |
| AC-03 | EN/ES parity | PASS (slice) | `npm run check:i18n` (480 messages); e2e `bilingual routes` ×12 pairs; language switch keeps state test; screenshots `docs/evidence/shots/` | Independent native-speaker editorial review pending |
| AC-04 | Original design | PASS | 3 prototypes + ADR-002; screenshots at 390/768/1366/1920 | Dark-theme screenshot pass pending |
| AC-05 | Navigation | PARTIAL | All live routes linked from nav/home/museum; keyboard shortcuts in ABX/Lossy; reduced-motion handling | Formal keyboard-only and screen-reader audit pending; "Your Hearing"/"My Results" not yet built (shown as in preparation) |
| AC-06 | Exact reference | PASS (WAV/AIFF/FLAC) | `tests/reference/media.test.ts` (11 fixtures, exact int hashes, 16/24/32-bit, 44.1/96/192 kHz) + `tests/unit/audio-*.test.ts` vs FFmpeg | ALAC/WavPack not supported |
| AC-07 | Codec support | PARTIAL | Lossless decoders verified; capability matrix in Audio Quality Center with live per-browser decode test (e2e: MP3, Opus, Vorbis decode at 48 kHz in Chromium); unsupported formats listed honestly | WebCodecs path, Firefox/WebKit verification, in-browser encoding, ALAC/WavPack/DSD pending |
| AC-08 | Playback | PARTIAL | Worklet core unit tests (sample-exact loop/switch, ADR-004 linear crossfade, identical-buffer null test); shared engine | Underrun stress under GPU/ML load; end-to-end captured null test through decode→align→gain→switch |
| AC-09 | DAC honesty | PARTIAL | Quality Center with evidence labels, `bitPerfect: unavailable`, setSinkId only with real picker; OS guides EN/ES | No physical DAC tests (BLOCKED: hardware) |
| AC-10 | DSD | NOT STARTED | — | M5 |
| AC-11 | Alignment | PARTIAL | `tests/reference/alignment.test.ts`, `tests/unit/alignment.test.ts`, `tests/unit/compare.test.ts` (integer/fractional, polarity, gain, noise, periodic, unrelated) | Drift, edits, resampled sources, calibrated confidence (needs M4) |
| AC-12 | Loudness | PARTIAL | `tests/reference/loudness.test.ts` (independent NumPy BS.1770 + FFmpeg, ±0.1 LU), EBU 3341 cases 1–2; same-interval gain + remeasure in pipeline | Full EBU Tech 3341/3342 suites; multichannel layouts |
| AC-13 | DSP | PASS (operators tested) | `tests/reference/{fft,window,spectrum,stft,resample,quantize,fourier}.test.ts` vs NumPy/SciPy | Dense SRC sweeps across all advertised ratios |
| AC-14 | Visualization | PARTIAL | Real STFT spectrograms, shared scales in paired views, legends, keyboard cursor, 2D default | CPU vs GPU numerical agreement not applicable yet (3D uses CPU-computed data); accessible data-table alternative for spectrogram pending |
| AC-15 | Museum | PARTIAL (7 of 12) | Waves, Fourier, Frequency Universe, Lossy, Loudness Illusion, Human Perception, Hardware live in EN/ES; staircase validated by simulation (tests/unit/staircase.test.ts) | Microscope, Lossless, Stereo (engine in progress with Sol), DSD, Mastering not started (not advertised) |
| AC-16 | Formal ABX | PASS (protocol) | `tests/reference/abx.test.ts`, `tests/unit/experiments.test.ts` (exact binomial vs BigInt, CP interval, crypto RNG, no xIs leak), e2e no-clue test, ADR-004 | Blinded human null-run (Astra decision boundary) not yet done |
| AC-17 | Samples | PASS | 8 original CC0 clips, manifest with checksums, encoder args, loudness, reproducible byte-for-byte rebuild | Only 8 of target ~24 clips; all synthetic (no acoustic recordings) |
| AC-18 | ML | NOT STARTED | — | M4 |
| AC-19 | Provenance | NOT STARTED | — | M4 |
| AC-20 | Privacy | PASS (slice, integration) | e2e network audit while analysing a local file and during ABX: no external or non-GET requests except the ADR-006 allowlist (beacon GET, same-origin /cdn-cgi/rum POST without private markers); real production payload inspected (`evidence/analytics-payload-production.txt`) | Results export/delete UI (My Results) pending |
| AC-21 | Security | PARTIAL | Malformed-input parser tests; strict CSP + headers | Fuzzing, `npm audit` gate, header tests on deployed origin |
| AC-22 | Accessibility | PARTIAL | Semantic controls, focus styles, reduced motion, aria labels localized | axe scan + manual screen-reader review pending |
| AC-23 | Performance | PARTIAL | Homepage JS 32.7 KiB gzip (budget 200); STFT 10 min/48 kHz in 2.6 s; SRC 16–61× realtime | Real-device timing, memory/cleanup soak tests |
| AC-24 | Free hosting | PASS (build) | `dist/asset-audit.json`: 137 files, largest 2.63 MiB, verified limits; no paid bindings | Production deploy evidence after first CI run |
| AC-25 | SEO | PASS (slice) | e2e checks lang, canonical, reciprocal hreflang + x-default per route; sitemap.xml with hreflang alternates; robots.txt; localized OG images (scripts/build-og.mjs) checked by e2e | — |
| AC-26 | Results | PASS (ABX) | My Results page EN/ES: IndexedDB schema v1, export all, validated import (tests/unit/results.test.ts), delete all, multiple-comparison note, non-clinical wording | Equipment profiles (multiple named setups) pending |
| AC-27 | Open science | PARTIAL | Open Science page EN/ES with verified numbers; fixtures + generator public | Model cards (M4), full methods for future rooms |
| AC-28 | Release | PARTIAL | README fresh-clone steps, CI workflow, rollback doc | First green CI run + deployment evidence; owner approval for custom domain |
