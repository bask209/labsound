# LabSound release report (phase 3, spec/15 §14)

_Started 2026-12-05 and finalised 2026-12-09 by Opus. The release decision belongs to the owner. **Production** (`main` 26e4aed, labsound.org) is still the pre-review release from 2026-11-30. The **release candidate** is `integration` b08d5da (draft PR #1). Merging it into `main` auto-deploys._

## 1. Release decision

**Recommendation: RELEASE.** Every blocker gate is green on the candidate. Astra's final independent retest (A17, on 81f8d50) returned **RELEASE-READY** with no remaining blockers. Opus then closed A17's two non-blocking follow-ups and one privacy gap it measured (b08d5da). These changes are limited to ABX storage and wording and are covered by new regressions.

| Gate | State | Evidence |
| --- | --- | --- |
| GitHub CI (Chromium, Firefox, WebKit) | PASSING on fcb6e03 (first green run since 2026-12-03) | test-build, cross-browser firefox, cross-browser webkit all success |
| Regression (unit, i18n, build, Chromium + Firefox e2e) | PASSING on b08d5da | i18n 1627, unit 697, build OK, Chromium 305 passed / 14 skipped, Firefox 211 passed / 8 skipped / 1 flaky (codec game, known), 0 failed. The ABX groups (A7, A15, A17 follow-ups) passed 34/34 per engine with retries off. |
| ABX formal-result integrity (A7→A17) | PASSING | A17: all six A15 findings CLEARED in Chromium and Firefox. A concurrent completion race, a replay after Delete all, two-visit expiry under clock skew, and a blocked upgrade mid-answer each produced exactly one result or none. Scores matched recounts and the exact binomial tail to 10⁻¹². |
| Scientific wording and behaviour (A14 10 P1 → A16 → A17) | PASSING | A16 cleared 7 of the 10 P1s. A17 cleared the last three, STFT narrowing, the stereo cloud and AAC trimming, against independent NumPy/SciPy/FFmpeg references in EN and ES. |
| Privacy (no personal audio, names, results or ABX assignments leave the device) | PASSING | A14: 96 journey checks. A16: 1,481 requests. A17: 1,511 requests across four full journeys. All were loopback GETs with no query string. There were 0 off-origin, WebSocket, or filename/hash leaks. Since b08d5da, Delete all also erases unfinished ABX runs. |
| Layout and accessibility | PASSING | A14 overflow sweep over 80 routes. A17: 48/48 journey width checks. C1–C6 measured (atlas labels ≥ 14.9:1, stable ES header, model-card tables at 390 px). |
| Licensing (code, notices, models, recordings) | PASSING | Notice provenance build gate (WP-A5LIC/A6LIC). Astra A8 recording audit. 5 recordings held. |
| SDK work isolated, does not block | PASSING | ADR-008: defer. Nothing from `wp/uisdk-eval` is merged. |

**Blockers** are only items that can produce a wrong scientific statement or result, leak private data, violate a licence, or break a core journey. Everything else is listed in §11 as an enhancement and does not hold the release.

**Review chain.** The independent audits A1–A17 were done by Astra (gpt-6.2-astra, read-only) and most implementation by Sol (gpt-6.2-sol). Opus wrote the specs, triaged each audit, made the wording fixes, did the creative review and ran every integration gate. From 2026-12-09, at the owner's request, all further work is Opus only. The A17 follow-ups (b08d5da) were written and verified by Opus and have not had an independent audit.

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
- ABX: scores, exact binomial tails and Clopper–Pearson intervals agree to 10⁻¹² (A14, A17).
- STFT: a steady 6 kHz tone narrows (67.4 → 7.3 Hz) and a 24 kHz/s chirp widens (185 → 1,490 Hz) from 1,024 to 8,192-sample Hann windows. The copy now states both (A17).
- AAC timing: with conflicting delay/padding metadata the decoder's PCM is kept byte-for-byte and reported as unverified (A17 vs FFmpeg).
- Hearing staircase: 1,000 simulated runs at visitor settings give a mean bias of −0.6% and a central 90% error of −44.5%…+48.1%. The result text states this range (A16).
- DSD: bit density, rate, signal-to-error (54.8 dB) and noise-transfer slopes for orders 1–5 agree with SciPy and closed forms (A14).
- Codec timing: zero-lag decode vs FFmpeg in Chromium, Firefox (after S-10) and WebKit (CI).
- ALAC/WavPack decode equals FFmpeg PCM on 9 fixtures; destination digital null in Chromium and Firefox.
- ML: sealed evaluation published with session-bootstrap intervals; weights hashed and unchanged since freezing.

## 4. Remaining scientific limitations
- No physical measurement: bit-perfect output, OS mixer state, DAC transparency and acoustic level are not verifiable from a browser. The owner hardware procedure (RELEASE_READINESS.md) is the only route.
- Lossy decoding depends on the visitor's browser and OS codecs (AAC unavailable in some Linux Firefox builds).
- ML sealed set: 4 files from 3 sessions; performer independence unresolved; 100% precision on so few sessions cannot establish population precision. Provenance abstains on about half.
- Hearing staircases give estimates near the 70.7% point under stationary-observer assumptions, not calibrated thresholds. The result text says so and gives the simulated error range.
- Firefox's native decoder rejects some AAC streams (A17's conflicting-timing fixture). The Lab shows a localized decoding error instead of a result.
- WebGPU numeric parity has not been checked on a real GPU adapter (owner RTX 5080 diagnostic pending).
- The LAME `mp3.wasm` has not been rebuilt byte for byte from its shipped source (needs Emscripten 2.0.8).

## 5. Creative and UX improvements
Phase 3 room identities, atlas and journeys, the Lab workspace, opaque sticky header, docked player and depth switch. The §13 creative review (OPUS_CREATIVE_A14.md) approved the journeys. Its six polish items C1–C6 are merged (1e3a571) and A17 measured each one:
- atlas labels ≥ 4.5:1 in light and dark;
- no clipped loudness units;
- intact model-card tables at 390 px;
- identical header geometry when “Detener todo el sonido” appears;
- aligned journey connectors;
- Frequency Hunter with signed cents and log-accurate markers.

## 6. UI SDK result and dependency decision
ADR-008: **defer**. Native Preact did all three workspace jobs at about a quarter of the startup JavaScript (16.5 vs ~78 KB gzip), mounted faster, and prerenders; the SDK's React path cannot prerender in our static build, the package is 0.1.0-beta without a changelog, and it would own only gesture state. The dev-only agent bridge was evaluated with a deny-by-default allowlist and is not merged; it is absent from production. Revisit conditions are in the ADR.

## 7. Privacy architecture
- All audio decoding, analysis, encoding, ML inference and results stay in the browser. There is no server that could receive files.
- Results, profiles and ABX runs live in IndexedDB/sessionStorage; ABX assignments are sealed with a non-extractable key until the run ends.
- Cloudflare Web Analytics (ADR-006) is excluded from the Lab, ABX, Perception and Loudness Illusion routes (ADR-007). The privacy page states honestly that a page-level beacon could technically read the page where it runs; a stronger guarantee (separate origin) is the owner's decision.
- Verified by e2e network audits in every run and by the A14, A16 and A17 journey probes. Hosted Cloudflare telemetry was outside those measurements.
- Delete all results erases history, every ABX run record, finished or not, and its key. Saved listening setups are deleted separately.

## 8. Licensing evidence
- Code Apache-2.0. Shipped dependency notices are generated from the actual client/worker module graph and fail the build when stale. `/LICENSE.txt`, `/NOTICE.txt`, `/third-party-licenses.txt`, `/models/LICENSES.txt`, codec source archives with SHA-256.
- `npm audit` gate in CI; LGPL `sharp` is build-time only and absent from `dist/`.
- Recordings: Astra A8 audit; 7 published with credits; 5 held for rights and rain pending a listening check. Held audio never entered `integration` (squash merge). The remote branch `wp/opus-lib` still contains it and should be deleted (§11).

## 9. Browser compatibility
| Engine | Evidence |
| --- | --- |
| Chromium | full e2e suite locally and in CI |
| Firefox | full site suite locally and in CI |
| WebKit | cross-browser suite in CI only (host lacks system libraries). **Correction (2026-12-09):** CI was red on every `integration` push from 2026-12-03 to fcb6e03 and earlier drafts of this report wrongly implied CI coverage; the failures were test-harness issues (fixed in fcb6e03, CI green on all jobs). WebKitGTK reports Opus encoding as supported but refuses it (E_UNSUPPORTED_CODEC at 48 kHz); the Lab shows an error rather than a file. Real Safari not tested. |
| Real Safari / iOS / Android hardware | not tested |
WebGL scenes probe-skip on this host (SELinux blocks the SwiftShader JIT) and run in CI under xvfb; A14 also rendered them in Chromium and in headed Firefox on llvmpipe.

## 10. Hardware validation limits
CPU-only development host, virtual 48 kHz PipeWire sink. No DAC, headphones, GPU adapter or mobile device has been measured. Hardware room calculators are arithmetic checks, not device measurements.

## 11. Remaining work
**Blockers:** none.

**Enhancements (do not hold the release):**
- Lab JSON pair identities.
- Lab polish: inspector tab labels, and viewport vs selection on the waveform.
- 3D DSD landscape at 390 px.
- Intermittent tests under host load: phase-3 audio continuity, Beyond CD, Stereo Space, codec game, docked player.
- WebKit in local runs.
- An independent audit of b08d5da.
- WebKit Opus encoding refusal (verify on real Safari; hide Opus when a trial encode fails).
- Owner hardware tests (Intel Arc 130V laptop, RTX 5080 desktop): see HARDWARE_TESTS_2026-12-09.md. No blockers; open P2/P3 items listed there (light-theme error contrast, CSP inline styles, stereo mono readout wording, Windows dev tooling).

**Owner decisions:**
1. Approve deploying PR #1 (merge `integration` → `main`).
2. Delete the remote branch `wp/opus-lib`, which contains held recordings in this public repo: `git push origin --delete wp/opus-lib`.
3. Optionally restrict the manual `workflow_dispatch` deploy to `main`. A17 noted that it deploys whatever commit it is run on. This is an infrastructure change, so it needs your approval.
4. Analytics architecture (separate origin or not).
5. LAME byte-for-byte rebuild.
6. Rain-clip listening check.
7. Freesound charango/cajón.
8. RTX 5080 WebGPU diagnostic.

## 12. Rollback path
- Every deploy is a Cloudflare Workers version: `npx wrangler deployments list`, then `npx wrangler rollback <version-id>`.
- Or revert the merge commit on `main`; CI redeploys the previous tree.
- `main` 26e4aed remains the known-good pre-review release.
- Rollback is safe for visitor data but not seamless. Production opens the results database at version 1. A browser that has already opened the new release, which uses version 3, gets a version error on the old one. The old release catches that error, so the page still shows and exports results, but My Results is empty and new results are not saved. Nothing is deleted, and the history reappears when the new release is redeployed. Unfinished ABX runs do not resume on the old release.
