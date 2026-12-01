# LabSound: live status (owner-facing)

_Last updated: 2026-12-01 12:00. **Production** (labsound.org, from `main` 26e4aed) = the pre-review release. **`integration`** (draft PR #1) = all review and phase-2 work, not deployed. Merging into `main` deploys automatically and needs the owner's approval. Detailed per-item status: docs/review/PHASE2_DELTA.md._

## Agents actually used (verified, not assumed)
| Role | Model (actual) | Mechanism | Delivered |
|---|---|---|---|
| Supervisor, creative director, integration | Claude Opus 5.5 | this session | design system, every room UI, content EN+ES, journeys, analytics/privacy, Cloudflare configuration, CI, docs |
| Astra (independent architecture/science) | `gpt-6.2-astra` (Codex CLI 0.172.0, xhigh, read-only) | `codex exec` | earlier: reference fixtures, architecture review, ADR-003. **Phase-2 audits A1 (fidelity, listening tests) and A2 (claims, spectra, parsers, XSS) done** (docs/review/ASTRA_A1.md, ASTRA_A2.md); A3 (DSD, mastering, re-check of fixes) running. |
| Sol (engine) | `gpt-6.2-sol` (Codex, xhigh, workspace-write) | `.worktrees/` per work package | earlier: DSP/media engine. **Merged: W2a, WP-FX (Firefox MP3), DSD engine, Mastering DSP, AAC timing fix (Astra A1 P0), ML matching + provenance.** Running: browser encoders, A2 display/parser fixes, WebGPU. Encoders and the worker pipeline moved to Opus. |
| Claude subagents | general-purpose | Agent tool | recording-licence research; Cloudflare Free documentation research |

One scheduler (`.worktrees/prompts/queue.sh`) runs all Codex work. It reads the reset time from Codex's own error and waits until then. Wave 2 starts only after Opus has merged wave 1.

## Implemented on `integration` (tested; not yet in production)
- **Rooms (10 of 12):**
  - Wave Room with the **interference field**.
  - Fourier Factory.
  - Frequency Universe.
  - **Digital Microscope** (new).
  - **Lossless Compression** (new).
  - Lossy Compression with the **reveal wipe**.
  - Loudness Illusion with the **loudness war** (browser limiter + measured normalisation, matched ≤ 0.1 LU).
  - Human Perception with the **masking map** (live noise band + draggable probe tone, own marks vs illustrative Schroeder model).
  - **Stereo Space** (new).
  - Hardware Room with **digital volume vs bit depth** (measured SNR, 16/24-bit, dither).
  - **Added:** DSD World (flagship) and Mastering Studio: all 12 rooms are built.
- **Homepage first-discovery sound pad** with an optional 60-second guide.
- **Connected journeys:** room ⇄ Audio Lab ⇄ blind ABX.
- **Challenges (all 11 types in the spec):** formal ABX (null test, resume across language switch, own files), Spot the compressed version (bitrate ladder = progressive difficulty), Guess the codec, Codec detective, Frequency hunter, Audio memory, Volume illusion, Stereo detective, Beyond CD.
- **Audio Lab:** workflows A and C, plus a local provenance check (“was this lossless file ever lossy?”). Workflow B (browser encoders) waits on Sol's encoder engine.
- **Firefox MP3 timing (S-10) fixed:** 17-file LAME matrix, zero lag vs FFmpeg in Firefox 159 and Chromium (Sol).
- **Other:** method cards in 12 rooms, equipment profiles, settings, guides, inline glossary.
- **Cloudflare Web Analytics:** narrow CSP exception and bilingual disclosure (ADR-006, owner addendum OD-2026-11-30).
- **Tests:** 343 unit/reference tests; 122 Chromium e2e, including 56 axe WCAG 2.2 AA scans and privacy network audits with the analytics allowlist; Firefox and WebKit cross-browser suite in CI.

## Applied to the live Cloudflare zone (infrastructure only, reversible)
- Always Use HTTPS.
- Minimum TLS 1.2.
- `www` → apex 301.
- DNSSEC: **active**, DS published and validated by `delv` (2026-12-01 12:00).

Details and rollback steps: docs/infrastructure/CLOUDFLARE_FREE.md.

## Not done (honest)
- Browser-side encoding.
- CPU-trained ML.
- Lossless provenance analyzer.
- WebGPU compute.
- Worker pipeline.
- ALAC, WavPack and DSD formats.
- Real-recording public library (9 recordings fetched for local training only, pending licence audit).
- Astra A3 (DSD, mastering, re-check of A1 fixes) and the deferred licence/analytics/Cloudflare/UX review.

## Needs the owner
- Approve or decline deploying `integration` (PR #1).
- Physical DAC/device validation (procedure in docs/review/RELEASE_READINESS.md).
- Licence decisions for the real-recording library after Astra's audit.

## Known limitations (also shown in the app)
- The browser cannot verify bit-perfect output, the OS mixer state or the volume.
- Lossy decoding depends on the visitor's browser.
- The public samples are still synthetic originals.
- There are no physical measurements yet.
