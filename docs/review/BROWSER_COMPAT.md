# Browser compatibility (review 2026-11-30)

Emulated desktop browsers via Playwright on a CPU-only Linux host. **Not** physical devices; no real DAC, no mobile hardware.

| Check | Chromium 1255 (Playwright) | Firefox 159 (Playwright, Ubuntu fallback build) | WebKit |
|---|---|---|---|
| All 39 routes × 4 widths × 2 themes load, 0 overflow | ✅ production sweep (312 loads) | not yet swept | see below |
| MP3 decode at native rate | ✅ | ✅ | |
| MP3 priming/delay handled (lag after decode vs master) | ✅ 0 samples (24/24) | ❌ **576 samples late (24/24)** — `trimPlan` does not match Firefox's MP3 output length convention; comparisons stay correct because cross-correlation compensates, but single-file timing is 12 ms off and `delayRemoved` metadata is wrong | |
| AAC-LC (M4A) decode | ✅ lag 0 (8/8) | ❌ decoder unavailable in this build ("Failed in this browser" shown, no hang) — consistent with Firefox relying on OS codecs for AAC on Linux | |
| Opus (Ogg) | ✅ lag 0 | ✅ lag 0 (15/15 measured) | |
| Vorbis (Ogg) | ✅ lag 0 | ✅ lag 0 (8/8) | |
| WAV/AIFF/FLAC (LabSound decoders) | ✅ exact | ✅ exact (same TS code) | |
| WebGPU adapter | none (headless) → WebGL 2 fallback reported honestly | not tested | |
| WebKit (Safari engine) | — | — | **BLOCKED**: Playwright WebKit needs system libraries that require root on this host (no sudo). Needs owner hardware (a Mac/iPhone) or a CI runner. Plan: add WebKit to GitHub Actions CI (ubuntu runners can install deps). |

Evidence: `docs/review/evidence/pairs-chromium.txt`, `pairs-firefox.txt`, `formats-firefox.txt`.
Actions: Sol — fix Firefox MP3 trimming in `src/lib/audio/decode.ts` with Firefox-specific fixtures (P0 fidelity); format matrix must stop claiming "Decoded and aligned in automated Chromium tests" as a universal row and show per-browser verification.
