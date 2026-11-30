# LabSound — live status (owner-facing)

_Last updated: 2026-11-30 10:55 · Milestone: **M1 done, M2/M3 in progress**. Live: https://labsound.org (auto-deployed from `main` by GitHub Actions)._

## Agents actually used (verified, not assumed)
| Role | Model (actual) | Mechanism | Delivered |
|---|---|---|---|
| Supervisor / product, UX, i18n, integration | Claude Opus 5.5 | this session | design system, 3 prototypes + choice, all UI/content EN+ES, integration, CI/CD, docs |
| Astra (architecture, independent validation) | `gpt-6.2-astra` via Codex CLI 0.172.0, xhigh | `codex exec` in worktree `wp/astra-ref` | independent NumPy/SciPy/FFmpeg golden fixtures + reference tests, architecture review (7 findings), ADR-003 |
| Sol (audio/DSP engine) | `gpt-6.2-sol` via Codex, xhigh | worktree `wp/sol-engine` | FFT, windows, STFT, Kaiser SRC, BS.1770-5, alignment, ABX/stats + 59 tests |
| Sol (media/playback) | `gpt-6.2-sol` via Codex, xhigh | worktree `wp/sol-media` | WAV/AIFF/FLAC decoders, lossy probes, worklet engine, sample library + 47 tests |

Astra's tests were written without access to Sol's code; Sol's code passed all of them on first integration.

## Shipped and verified
- **Deployed** to Cloudflare Workers Static Assets (free plan, no Worker script) via GitHub Actions on every green `main`; public repo https://github.com/bask209/labsound.
- Rooms live (EN+ES): Wave Room, Fourier Factory, Frequency Universe, Lossy Compression, Loudness Illusion, Human Perception, Hardware Room (7 of 12). Challenges: formal ABX + casual "Spot the compressed version". Your Hearing hub, My Results (IndexedDB, export/validated import/delete), Audio Lab, Audio Quality Center with live format matrix.
- Quality gates: 296 unit/reference tests; 64 Playwright checks incl. 34 axe WCAG 2.2 AA scans (light+dark), privacy network audit, no-autoplay, ABX no-clue, 390/768 px overflow sweep over all routes, OG/sitemap/hreflang.

## Earlier slice details
- Bilingual static site, 12 route pairs, `/` bilingual entry, 404. `npm run check:i18n`: 480 messages in parity.
- Fourier Factory, Frequency Universe (2D + lazy 3D WebGPU/WebGL), Lossy Compression comparison, formal ABX, Audio Lab, Audio Quality Center, Open Science, Glossary (30 terms), Privacy.
- Tests: **287 unit/reference tests passing**, **18 Playwright e2e passing** (routes/SEO, no-autoplay, privacy network audit, ABX no-clue, language switch state, real lossy pipeline).
- Static build: 137 files, 26.9 MiB, largest 2.63 MiB; homepage JS 32.7 KiB gzip.

## Decisions made autonomously (ADRs)
ADR-001 stack/hosting (Astro + Preact, Workers Static Assets), ADR-002 visual direction, ADR-003 DSP conventions (Astra), ADR-004 linear crossfade (from Astra's review: equal-power would add a +3 dB cue in ABX).

## Paused: Codex usage limit (owner rule: wait and retry)
- 10:12: usage limit for `gpt-6.2-astra` and `gpt-6.2-sol`; relaunched at 14:15.
- 14:22: limit hit again mid-run; next reset reported as 19:15. Partial Sol work is preserved uncommitted in worktrees `wp/sol-w2a` (sampling, stereo, lossless, FLAC stats) and `wp/sol-w2b` (worker pipeline, memory budgets).
- Scheduled: `labsound-wt/prompts/relaunch2.sh` at 19:16 resumes both Sol runs (instructed to finish their partial work, not restart) and runs Astra's integration review #1 and the new UX/IA review requested by the owner; each retries every 10 min while limited. Vitest in the Codex sandbox now uses `--configLoader native` (the default loader failed with EROFS on the read-only shared node_modules).

## In progress / next (planned order)
1. After Codex reset (14:15): merge Sol W2a → wire Digital Microscope, Lossless, Stereo rooms (content ready); merge Sol W2b → move decode/STFT/compare into the worker; act on Astra review #1 (incl. residual-level plausibility check).
2. Sol wave 3: DSD parser + validated decimation (DSD World), Mastering DSP (EQ/compressor/limiter, experimental mode isolation), WebCodecs path.
3. M4 (Sol + Astra): CPU-trained alignment-confidence and lossy-provenance models with source-level splits, held-out validation, model cards; ship only if they beat the deterministic baseline.
4. Firefox/WebKit e2e, end-to-end captured null test through the playback path, independent Spanish editorial review, SBOM, `npm audit` gate.

## Blocked / needs owner
- Custom domain labsound.org: attached (Workers Custom Domains, free), live.
- Physical DAC/headphone/mobile device tests: need real hardware and owner approval.
- AAC sample distribution patent question: docs/LICENSING.md.

## Known limitations (also shown in the app)
Browser cannot verify bit-perfect output, OS mixer state or volume; lossy decode depends on the visitor's browser; samples are synthetic originals; no physical measurements yet.
