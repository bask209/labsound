# LabSound — live status (owner-facing)

_Last updated: 2026-11-30 · Milestone: **M1 integrated bilingual vertical slice** (M0 discovery done)._

## Agents actually used (verified, not assumed)
| Role | Model (actual) | Mechanism | Delivered |
|---|---|---|---|
| Supervisor / product, UX, i18n, integration | Claude Opus 5.5 | this session | design system, 3 prototypes + choice, all UI/content EN+ES, integration, CI/CD, docs |
| Astra (architecture, independent validation) | `gpt-6.2-astra` via Codex CLI 0.172.0, xhigh | `codex exec` in worktree `wp/astra-ref` | independent NumPy/SciPy/FFmpeg golden fixtures + reference tests, architecture review (7 findings), ADR-003 |
| Sol (audio/DSP engine) | `gpt-6.2-sol` via Codex, xhigh | worktree `wp/sol-engine` | FFT, windows, STFT, Kaiser SRC, BS.1770-5, alignment, ABX/stats + 59 tests |
| Sol (media/playback) | `gpt-6.2-sol` via Codex, xhigh | worktree `wp/sol-media` | WAV/AIFF/FLAC decoders, lossy probes, worklet engine, sample library + 47 tests |

Astra's tests were written without access to Sol's code; Sol's code passed all of them on first integration.

## Shipped and verified (this slice)
- Bilingual static site, 12 route pairs, `/` bilingual entry, 404. `npm run check:i18n`: 480 messages in parity.
- Fourier Factory, Frequency Universe (2D + lazy 3D WebGPU/WebGL), Lossy Compression comparison, formal ABX, Audio Lab, Audio Quality Center, Open Science, Glossary (30 terms), Privacy.
- Tests: **287 unit/reference tests passing**, **18 Playwright e2e passing** (routes/SEO, no-autoplay, privacy network audit, ABX no-clue, language switch state, real lossy pipeline).
- Static build: 137 files, 26.9 MiB, largest 2.63 MiB; homepage JS 32.7 KiB gzip.

## Decisions made autonomously (ADRs)
ADR-001 stack/hosting (Astro + Preact, Workers Static Assets), ADR-002 visual direction, ADR-003 DSP conventions (Astra), ADR-004 linear crossfade (from Astra's review: equal-power would add a +3 dB cue in ABX).

## In progress / next (planned order)
1. First CI run on GitHub + deploy to `*.workers.dev`; set `LABSOUND_SITE_URL`.
2. M2: capability matrix page, WebCodecs path, Firefox/WebKit checks, end-to-end captured null test, My Results (import/export/delete), sitemap, OG images, axe scan, dark-theme screenshots.
3. M3: Wave Room, Digital Microscope, Lossless room, more curated clips, casual games.
4. M4: CPU-trained alignment-confidence + provenance models with held-out validation.
5. M5: DSD World, Loudness Illusion, Human Perception, Stereo, Mastering, Hardware rooms.

## Blocked / needs owner
- Custom domain (labsound.org): owner registers; then see docs/DEPLOY.md.
- Physical DAC/headphone/mobile device tests: need real hardware and owner approval.
- AAC sample distribution patent question: docs/LICENSING.md.

## Known limitations (also shown in the app)
Browser cannot verify bit-perfect output, OS mixer state or volume; lossy decode depends on the visitor's browser; samples are synthetic originals; no physical measurements yet.
