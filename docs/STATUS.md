# LabSound: live status (owner-facing)

_Last updated: 2026-12-01 17:00. **Production** (labsound.org, from `main` 26e4aed) = the pre-review release. **`integration`** (draft PR #1) = all review and phase-2 work, not deployed. Merging into `main` deploys automatically and needs the owner's approval. Detailed per-item status: docs/review/PHASE2_DELTA.md._

## Agents actually used (verified, not assumed)
| Role | Model (actual) | Mechanism | Delivered |
|---|---|---|---|
| Supervisor, creative director, integration | Claude Opus 5.5 | this session | design system, every room UI, content EN+ES, journeys, analytics/privacy, Cloudflare configuration, CI, docs |
| Astra (independent architecture/science) | `gpt-6.2-astra` (Codex CLI 0.172.0, xhigh, read-only) | `codex exec` | earlier: reference fixtures, architecture review, ADR-003. **Phase-2 audits A1, A2 and A3 (DSD, mastering, re-check of A1 fixes) done**; every A3 finding fixed (Sol: compressor RMS precision, Float32 range; Opus: copy). A4 (today's merges, ABX gate re-check, encoders, GPU) running. |
| Sol (engine) | `gpt-6.2-sol` (Codex, xhigh, workspace-write) | `.worktrees/` per work package | earlier: DSP/media engine. **Merged: W2a, WP-FX (Firefox MP3), DSD engine, Mastering DSP, AAC timing fix (Astra A1 P0), ML matching + provenance, A2 display/parser fixes, browser encoders, A3 DSP fixes, WebGPU compute (not yet wired to rooms).** Running: analysis worker pipeline (W2b, restarted on current integration). |
| Claude subagents | general-purpose | Agent tool | recording-licence research; Cloudflare Free documentation research |

Codex packages run via `.worktrees/prompts/runone.sh` (one package per worktree, parallel), retrying every 15 min while a usage limit is in effect. No usage cap (owner, 2026-12-01).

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
- **Audio Lab:** all three workflows. **B (new): make MP3/AAC/Opus/Vorbis/FLAC versions of your own file in the browser**, automatically paired with the source for alignment, level matching, difference and ABX; browser MP3/Vorbis match FFmpeg reference encodes on the jazz master. Plus a local provenance check (“was this lossless file ever lossy?”) and DSF/DFF input.
- **Firefox MP3 timing (S-10) fixed:** 17-file LAME matrix, zero lag vs FFmpeg in Firefox 159 and Chromium (Sol).
- **Other:** method cards in 12 rooms, equipment profiles, settings, guides, inline glossary.
- **Cloudflare Web Analytics:** narrow CSP exception and bilingual disclosure (ADR-006, owner addendum OD-2026-11-30).
- **Tests:** 533 unit/reference tests; 154 Chromium e2e, including 56 axe WCAG 2.2 AA scans and privacy network audits with the analytics allowlist; Firefox and WebKit cross-browser suite in CI.

## Applied to the live Cloudflare zone (infrastructure only, reversible)
- Always Use HTTPS.
- Minimum TLS 1.2.
- `www` → apex 301.
- DNSSEC: **active**, DS published and validated by `delv` (2026-12-01 12:00).

Details and rollback steps: docs/infrastructure/CLOUDFLARE_FREE.md.

## Not done (honest)
- WebGPU compute is merged but not used by any room yet, and its numeric parity is unverified (no real GPU adapter in this environment).
- Worker pipeline for analysis (Sol, running).
- AAC encoding only where the browser exposes it (not in Playwright's Chromium).
- ALAC and WavPack formats.
- Real-recording public library (9 recordings fetched for local training only, pending licence audit).
- Astra A4 (running) and the deferred licence/analytics/Cloudflare/UX review.

## Needs the owner
- Approve or decline deploying `integration` (PR #1).
- Physical DAC/device validation (procedure in docs/review/RELEASE_READINESS.md).
- Licence decisions for the real-recording library after Astra's audit.

## Known limitations (also shown in the app)
- The browser cannot verify bit-perfect output, the OS mixer state or the volume.
- Lossy decoding depends on the visitor's browser.
- The public samples are still synthetic originals.
- There are no physical measurements yet.
