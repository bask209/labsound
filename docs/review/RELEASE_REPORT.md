# LabSound release report (phase 3, spec/15 §14)

_Draft started 2026-12-05 by Opus. The release decision belongs to the owner. **Production** (`main` 26e4aed, labsound.org) is still the pre-review release from 2026-11-30. **`integration`** (draft PR #1) carries 270+ commits of review, phase-2 and phase-3 work. Merging into `main` auto-deploys._

## 1. Release decision (to be finalised after the gates below)

| Gate | State | Evidence |
| --- | --- | --- |
| Regression (unit, i18n, build, Chromium + Firefox e2e) | PASSING on 090d252 (rerun on the final candidate) | i18n 1616, unit 686, Chromium 269/14 skipped, Firefox 176/8 skipped, 0 failed |
| ABX formal-result integrity (A7→A15) | PENDING Astra A15 | A13's two P1s fixed in round 4 (d8934e9); six regressions fail on b57ae1f and pass on d8934e9 |
| Scientific wording and behaviour (A14, 10 P1) | FIXED (e11947f), independent recheck folded into A15 follow-up | 48 EN/ES regressions fail on d28eb6d and pass now |
| Privacy (no personal audio, names, results or ABX assignments leave the device) | PASSING | A14: 96 journey checks, no outbound HTTP(S), WebSocket or non-GET request; e2e network audits; ADR-007 analytics route isolation |
| Licensing (code, notices, models, recordings) | PASSING | notice provenance build gate (WP-A5LIC/A6LIC); Astra A8 recording audit; 5 recordings held |
| SDK work isolated, does not block | PASSING | ADR-008: defer; nothing from `wp/uisdk-eval` merged |

**Blockers** are only items that can produce a wrong scientific statement or result, leak private data, violate a licence, or break a core journey. Everything else is listed in §9 as an enhancement and does not hold the release.

## 2. Completed features
- **Museum:** 12 rooms with distinct identities and a signature experiment each (interference field, reveal wipe, loudness war, masking map, digital volume vs bit depth, DSD noise-shaping landscape, Fourier helix, stereo phase space, …). Explore / Understand / Investigate depth on every room, with a method card (equations, parameters, raw data export, limits).
- **Museum atlas and six guided journeys** (transit-map metaphor), EN/ES.
- **Audio Lab professional workspace:** file list, playback stage and tabbed inspector, resizable panes, spectrogram zoom/pan linked to the waveform, alignment, level matching, difference, loudness (BS.1770/EBU R128), spectrum, provenance check, JSON/CSV export. Browser encoding to MP3/AAC/Opus/Vorbis/FLAC. Formats: WAV, AIFF, FLAC, MP3, AAC, Opus, Vorbis, ALAC, WavPack, DSF/DFF.
- **Challenges:** formal ABX with sealed assignments, null control, resume and history (round 4 design: one authoritative run record), plus nine games.
- **3D where it explains something** (Fourier, DSD, stereo), each with a 2D fallback.
- **WebGPU:** parity-verified display path only; CPU stays authoritative; visitor diagnostic with local JSON export.
- **ML v2:** CPU-trained matching and provenance models, frozen, evaluated once on a sealed fresh set; model cards on Open Science.
- **Library:** 7 audited real recordings (with credits and caveats) added to the synthetic originals.

## 3. Verified scientific improvements
Each item names the independent check, not the implementer's own test.
- Loudness: −23.0035 LUFS vs FFmpeg −23.010 on a 1 kHz sine; reference fixtures bound the engine within 0.0095 LU / 0.0011 dBTP over 18 cases (A14).
- Alignment and gain: +480 samples and +6.0206 dB recovered exactly in all eight browser cells (A14).
- Spectrum CSV: every bin within 0.00005 Hz / 0.00006 dB of an independent NumPy computation (A14).
- ABX: scores, exact binomial tails and Clopper–Pearson intervals agree to 10⁻¹² (A14).
- DSD: bit density, rate, signal-to-error (54.8 dB) and noise-transfer slopes for orders 1–5 agree with SciPy and closed forms (A14).
- Codec timing: zero-lag decode vs FFmpeg in Chromium, Firefox (after S-10) and WebKit (CI).
- ALAC/WavPack decode equals FFmpeg PCM on 9 fixtures; destination digital null in Chromium and Firefox.
- ML: sealed evaluation published with session-bootstrap intervals; weights hashed and unchanged since freezing.

## 4. Remaining scientific limitations
- No physical measurement: bit-perfect output, OS mixer state, DAC transparency and acoustic level are not verifiable from a browser. The owner hardware procedure (RELEASE_READINESS.md) is the only route.
- Lossy decoding depends on the visitor's browser and OS codecs (AAC unavailable in some Linux Firefox builds).
- ML sealed set: 4 files from 3 sessions; performer independence unresolved; 100% precision on so few sessions cannot establish population precision. Provenance abstains on about half.
- Hearing staircases give estimates near the 70.7% point under stationary-observer assumptions, not calibrated thresholds (A14 wording fix in progress).
- WebGPU numeric parity has not been checked on a real GPU adapter (owner RTX 5080 diagnostic pending).
- The LAME `mp3.wasm` has not been rebuilt byte for byte from its shipped source (needs Emscripten 2.0.8).

## 5. Creative and UX improvements
Phase 3 room identities, atlas and journeys, the Lab workspace, opaque sticky header, docked player, depth switch. The §13 creative review (OPUS_CREATIVE_A14.md) approves the journeys and lists six polish items (C1–C6), in progress on `wp/sol-a14ux` with A14's four P2 usability items.

## 6. UI SDK result and dependency decision
ADR-008: **defer**. Native Preact did all three workspace jobs at about a quarter of the startup JavaScript (16.5 vs ~78 KB gzip), mounted faster, and prerenders; the SDK's React path cannot prerender in our static build, the package is 0.1.0-beta without a changelog, and it would own only gesture state. The dev-only agent bridge was evaluated with a deny-by-default allowlist and is not merged; it is absent from production. Revisit conditions are in the ADR.

## 7. Privacy architecture
- All audio decoding, analysis, encoding, ML inference and results stay in the browser. There is no server that could receive files.
- Results, profiles and ABX runs live in IndexedDB/sessionStorage; ABX assignments are sealed with a non-extractable key until the run ends.
- Cloudflare Web Analytics (ADR-006) is excluded from the Lab, ABX, Perception and Loudness Illusion routes (ADR-007). The privacy page states honestly that a page-level beacon could technically read the page where it runs; a stronger guarantee (separate origin) is the owner's decision.
- Verified by e2e network audits in every run and by A14's 96 journey probes.

## 8. Licensing evidence
- Code Apache-2.0. Shipped dependency notices are generated from the actual client/worker module graph and fail the build when stale. `/LICENSE.txt`, `/NOTICE.txt`, `/third-party-licenses.txt`, `/models/LICENSES.txt`, codec source archives with SHA-256.
- `npm audit` gate in CI; LGPL `sharp` is build-time only and absent from `dist/`.
- Recordings: Astra A8 audit; 7 published with credits; 5 held for rights and rain pending a listening check. Held audio never entered `integration` (squash merge).

## 9. Browser compatibility
| Engine | Evidence |
| --- | --- |
| Chromium | full e2e suite locally and in CI |
| Firefox | full site suite locally and in CI |
| WebKit | cross-browser suite in CI only (host lacks system libraries) |
| Real Safari / iOS / Android hardware | not tested |
WebGL scenes probe-skip on this host (SELinux blocks the SwiftShader JIT) and run in CI under xvfb; A14 also rendered them in Chromium and in headed Firefox on llvmpipe.

## 10. Hardware validation limits
CPU-only development host, virtual 48 kHz PipeWire sink. No DAC, headphones, GPU adapter or mobile device has been measured. Hardware room calculators are arithmetic checks, not device measurements.

## 11. Remaining work
**Blockers (must close before release):** A14 P1s (in progress), A15 ABX retest (next), final regression gate.
**Enhancements (do not hold the release):** A14 P2s and creative polish C1–C6 (in progress); Lab JSON pair identities; Lab polish (inspector tab labels, viewport vs selection on the waveform); 3D DSD landscape at 390 px; flaky "gates JSON export" and codec-game tests; WebKit in local runs.
**Owner decisions:** deploy PR #1; delete remote branch `wp/opus-lib` (contains held recordings); analytics architecture; LAME byte-for-byte rebuild; rain-clip listening check; Freesound charango/cajón; RTX 5080 diagnostic.

## 12. Rollback path
- Every deploy is a Cloudflare Workers version: `npx wrangler deployments list`, then `npx wrangler rollback <version-id>`.
- Or revert the merge commit on `main`; CI redeploys the previous tree.
- `main` 26e4aed remains the known-good pre-review release.
