# LabSound: live status (owner-facing)

_Last updated: 2026-12-02 02:00. **Production** (labsound.org, from `main` 26e4aed) = the pre-review release. **`integration`** (draft PR #1) = all review and phase-2 work, not deployed. Merging into `main` deploys automatically and needs the owner's approval. Detailed per-item status: docs/review/PHASE2_DELTA.md._

## Agents actually used (verified, not assumed)
| Role | Model (actual) | Mechanism | Delivered |
|---|---|---|---|
| Supervisor, creative director, integration | Claude Opus 5.5 | this session | design system, every room UI, content EN+ES, journeys, analytics/privacy, Cloudflare configuration, CI, docs |
| Astra (independent architecture/science) | `gpt-6.2-astra` (Codex CLI 0.172.0, xhigh, read-only) | `codex exec` | earlier: reference fixtures, architecture review, ADR-003. **Phase-2 audits A1–A5 done.** A4 findings all fixed (ABX blinding + sealed resume, GPU admission/retry, LAME source, DSD descriptor). **A5 (release review: licences, analytics/privacy, Cloudflare fit, EN/ES UX at 390/1366 px): 0 P0, 6 P1, 6 P2** — Opus items fixed (phone menu name, ABX trial reflow, inspector wrap, privacy copy, stricter analytics checks); Sol items queued (below). |
| Sol (engine) | `gpt-6.2-sol` (Codex, xhigh, workspace-write) | `.worktrees/` per work package | earlier: DSP/media engine. **Merged: W2a, WP-FX (Firefox MP3), DSD engine, Mastering DSP, AAC timing fix (Astra A1 P0), ML matching + provenance, A2 display/parser fixes, browser encoders, A3 DSP fixes, WebGPU compute (not yet wired to rooms).** Also merged: analysis worker pipeline (W2b), A4 fixes. **Queued (Codex usage limit until ~05:00, auto-retry): WP-A5LAB** (Audio Lab version race, bounded off-thread spectrum + memory budget, stable comparison, filename label, LAME notice at the MP3 control) and **WP-A5LIC** (notices generated from the real client+worker module graph, Apache LICENSE/NOTICE shipped, libogg COPYING, wrapper archive without test media, LAME relink steps, sample/model credits). |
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
- **Docked player (new):** a playing clip keeps pause/position on screen after you scroll away (phones especially).
- **Tests:** 556 unit/reference tests; 158 Chromium e2e, including axe WCAG 2.2 AA scans, 390 px phone regressions and privacy network audits with the analytics allowlist. **Cross-browser: the full site suite passes in Chromium, Firefox and WebKit (Safari's engine) in CI** (blocking job; virtual audio device on the runners). It found and we fixed two real bugs: stereo refused on mono/unknown output devices (all playback broken in WebKit) and a homepage sound-pad start race. CI's `npm audit` gate was failing on a new `ws` advisory (dev tooling only) — fixed with an override.

## Applied to the live Cloudflare zone (infrastructure only, reversible)
- Always Use HTTPS.
- Minimum TLS 1.2.
- `www` → apex 301.
- DNSSEC: **active**, DS published and validated by `delv` (2026-12-01 12:00).

Details and rollback steps: docs/infrastructure/CLOUDFLARE_FREE.md.

## Not done (honest)
- WebGPU compute is merged but not used by any room yet, and its numeric parity is unverified (no real GPU adapter in this environment).
- Audio Lab spectrum still computed on the main thread in full (A5 P1, Sol WP-A5LAB queued).
- Third-party notices are a hand list, missing Preact Signals and @swc/helpers notices (A5 P1, Sol WP-A5LIC queued).
- AAC encoding only where the browser exposes it (not in Playwright's Chromium).
- ALAC and WavPack formats.
- Real-recording public library (9 recordings fetched for local training only, pending licence audit).

## Needs the owner
- Approve or decline deploying `integration` (PR #1).
- **Analytics vs. privacy (A5 P1):** the Cloudflare beacon runs with the page's own access, so no code can guarantee it cannot read private data on the page. The privacy page now says so honestly. A strict guarantee needs either no beacon on the Lab/ABX origin or moving private workflows to a beacon-free subdomain — your call.
- Whether `mp3.wasm` must be rebuilt from source and checked byte for byte before release (needs emsdk 2.0.8 ≈ 1 GB).
- Physical DAC/device validation (procedure in docs/review/RELEASE_READINESS.md).
- Licence decisions for the real-recording library after Astra's audit.

## Known limitations (also shown in the app)
- The browser cannot verify bit-perfect output, the OS mixer state or the volume.
- Lossy decoding depends on the visitor's browser.
- The public samples are still synthetic originals.
- There are no physical measurements yet.
