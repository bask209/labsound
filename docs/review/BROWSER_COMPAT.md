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

## CI evidence (GitHub Actions ubuntu runner, PR #1, run 46519745292)
`tests/e2e/xbrowser.spec.ts` — decode timing vs FLAC master (piano-nocturne), plus 7 routes load without page errors in each browser (114 tests passed):

| Codec | Chromium | Firefox | WebKit |
|---|---|---|---|
| MP3 128 | 0 samples | **576 samples late** | 0 samples |
| AAC 128 | 0 samples | 0 samples (system codecs present on CI; unavailable in this host's fallback build) | 0 samples |
| Opus 128 | 0 samples | 0 samples | 0 samples |
| Vorbis q3 | 0 samples | 0 samples | 0 samples |

Conclusion: decode-delay handling is correct in Chromium and WebKit; Firefox MP3 needs the `trimPlan` fix (S-10, Sol). WebKit status upgraded from BLOCKED (local) to verified in CI for these checks; real Safari/iOS hardware remains untested.

## Astra 6.3 test coverage (2026-12-15)

The blocking `firefox-site` and `webkit-site` projects include the accessibility,
Lab workspace, encoder and CPU-only GPU diagnostic fixtures. The separate
`firefox` and `webkit` projects check route smoke tests and alignment against
the FLAC master. The test runner prints skip counts by project and reason.

- Chromium CDP supplies the native two-finger gesture for the Lab pinch test.
  Firefox and WebKit still exercise the Lab's wheel, keyboard and viewport controls.
- Playwright can crash a renderer with Chromium CDP or Firefox's
  `about:crashcontent`. For WebKit, the recovery test closes the page while the
  final IndexedDB open is held, then restores the saved run in a new page.
- Native AAC and Opus availability depends on the engine and OS. The tests
  encode a short PCM buffer with the browser's own codec API and check for the
  decoder description required by the container writer. Some WebKit builds
  advertise Opus support before the actual encode fails.
- GPU numerical tests use an independent WebGPU capability check. Run
  `gpu.spec.ts` with `LABSOUND_GPU_HARDWARE=1` on a hardware runner to make missing
  support fail the suite.

### Engine limits found by the wider coverage (PR #7 CI, 2026-12-15)

- **Firefox:** the content process crashes while axe scans the whole active Lab bench (spectrogram overlay open). The full-bench scan is skipped in Firefox; the comparison-panel scan still runs there, and Chromium and WebKit run the full-bench scan.
- **Linux WebKit (Playwright build):** the Opus capability probe passes, but the real Opus encode fails with `E_UNSUPPORTED_CODEC`, which the Lab shows to the visitor as "not available in this browser". The round-trip test is marked `fixme` for WebKit until it can be reproduced on Safari for macOS.
- **Linux WebKit:** the Ogg Vorbis decoder returns one extra frame at the end (144,001 for 144,000) because it ignores the final granule trim. The round-trip allows a one-frame difference in WebKit only; alignment lag must still be below half a sample.
