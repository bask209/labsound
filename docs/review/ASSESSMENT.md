# Independent assessment — LabSound (2026-11-30)

Reviewer: Opus 5.5 acting as independent principal reviewer (the same model built the current release; this review deliberately re-derives everything from `spec/` and from observed behaviour, and is itself subject to Astra's independent audit, scheduled for the 19:16 Codex window).

## Method
1. Re-read all 16 specification files; rebuilt the requirements matrix (`TRACEABILITY.md`) without reusing previous statuses.
2. Production sweep with Playwright/Chromium against https://labsound.org: 39 routes × 4 widths (390/768/1366/1920) × 2 themes = **312 page loads** (`shots/before/sweep-chromium.json`, screenshots in `shots/before/`).
3. Persona walkthroughs with real interactions (`scripts/review-interact.mjs`, `shots/interactions/`): first-visit hero, mobile museum → Lossy room playback, keyboard-only homepage, reduced motion + dark + Spanish, engineer 3D view, audiophile diagnostics, Spanish-only visitor in the Lab.
4. Code inspection of fidelity-critical paths (decode trimming, compare pipeline, ABX route, worklet).

## Headline verdict
LabSound today is a **credible, well-tested vertical slice**, not the product the specification describes. The engineering foundation (decoders, DSP, loudness, alignment, ABX statistics) is real and independently validated for its tested scope. The experience layer is about **40 % of the vision**: 7 of 12 rooms, 1 of 9 casual games, 1 of 3 Lab workflows, no ML, no provenance analyzer, no DSD, no browser encoding, no GPU compute, 8 synthetic clips instead of ~24 real ones. Room interiors still share one template, so the "museum" feels like a well-styled course rather than twelve distinct exhibitions.

## Measured facts (production)
- 312/312 loads HTTP 200; **0** horizontal overflow at any width/theme; median navigation-to-load 194 ms on this host.
- **The only console error on every page is a Cloudflare Web Analytics beacon injected by Cloudflare** (blocked by our CSP). Privacy impact today: none (blocked), but it contradicts the "no tracking" promise and must be disabled at the zone (owner action).
- `Permissions-Policy` lists an unrecognized `bluetooth` feature (console warning).
- Keyboard: skip link first, visible 3 px focus ring throughout the homepage; the three "Tools" cards receive focus while partially off-screen (scroll-into-view issue under the sticky header).
- WebGPU: headless Chromium has no adapter; the 3D view correctly reports "WebGL 2 (fallback)". No GPU **compute** exists anywhere.

## P0 findings (must fix before the next public release)
| # | Area | Finding | Evidence |
|---|---|---|---|
| P0-1 | Privacy | Cloudflare RUM beacon injected into HTML (blocked by CSP) | sweep errors ×312; `curl -A Chrome` shows `<script src=static.cloudflareinsights.com/...>` |
| P0-2 | Validity | Locale switch during ABX / Spot / Loudness / Perception experiments discards the session (spec 04 requires preserving answers and randomization) | code: AbxTest has no persistence; I18N-04 |
| P0-3 | Core experience | Frequency Universe: playback is not linked to the spectrogram (no playhead, no click-to-seek) — the room's central promise "see what you hear" is broken | interaction shot 30 |
| P0-4 | Layout defects | ABX setup: recording select overlaps "Version A" label at 1366 px; Lossy room A/B/Difference switch becomes a lavender blob when wrapped on mobile; ABX panel still in pre-redesign style | shots `chromium_light_1366_en_challenges_abx.png`, interaction 13 |
| P0-5 | Lab | Audio Lab is a bare upload form; Workflow A (prepared versions) is not in the Lab and Workflow B (generate variants) is missing | shot `chromium_light_1366_en_lab.png` |
| P0-6 | Room identity | All rooms share one template; spec 05 requires each room to have its own visual identity and memorable discovery moment | visual review |
| P0-7 | Science depth | "Investigate" mode is mostly additional paragraphs; spec requires derivations, parameters, raw data and reproducible numerical experiments | content review |

Scientific/fidelity P0 candidates (residual-level plausibility, spectral-difference clamping, double-trim across browsers) are assigned to Astra's audit; they are **not** assumed correct.

## What is genuinely good (keep)
- Independent validation culture: Astra's NumPy/SciPy/FFmpeg fixtures; exact integer equality for WAV/AIFF/FLAC; BS.1770 vs FFmpeg within 0.04 LU.
- Honest diagnostics vocabulary (measured / reported / unavailable) and refusal paths (ambiguous alignment correctly refuses ABX — demonstrated on a periodic test signal during review).
- Pop visual system on the home page and museum index; generative room art computed from real maths.
- Static, free, fast hosting with strict CSP and isolation headers.

## Persona findings (condensed; details in VISUAL_CRITIQUE.md)
| Persona | Would they stay? | Biggest friction | Biggest missed opportunity |
|---|---|---|---|
| Complete beginner | Yes for 1–2 min (hero is fun) | Rooms open with sliders before a "why should I care" moment | A guided 60-second "first discovery" path |
| Teen into music | Maybe | No real songs; synthetic clips sound artificial; only one game | Game ladder with real music, sharing a result card |
| Audiophile with DAC | Partly | Output-device selection only works in Firefox; no bit-depth/rate mismatch guidance; no null test evidence | A "signal-path trust report" with measured null test |
| Musician / producer | Partly | No mastering room, no loudness-normalization preview per platform | Mastering Studio with A/B against original at matched loudness |
| Electrical engineer | Yes, for the Fourier and DFT labs | No raw data export in most rooms; no SRC/filter responses to inspect | Filter/SRC inspector, impulse & frequency responses |
| DSP researcher (PhD) | Briefly | Investigate mode shallow; no methods versioning; no notebooks | Reproducible "method cards" with equations, parameters, fixtures, code links |
| Spanish-only visitor | Yes (good parity) | Some numeric axis labels use "k" suffixes; English-only codec names fine | Native-speaker editorial review |
| Mobile user | Yes | Segmented controls wrap badly; 3D not useful on phones; long pages | Sticky mobile transport and tabbed linked views |

## Plan (see BACKLOG.md for the full prioritized list)
- **Now (Opus, integration branch):** P0-2…P0-7 in the experience layer; Lab redesign with Workflows A and C; room-specific identities; Investigate-mode method cards; inline glossary; equipment profiles; more games built on validated engines; SEO content for genuine queries.
- **Astra (19:16):** independent scientific/technical/security audit challenging this assessment and the matrix; then UX/IA review.
- **Sol (19:16, sequential under tight allowance):** finish rooms engine (Microscope/Lossless/Stereo) → DSD engine → Mastering DSP → worker pipeline; then browser encoders (L2), ML and provenance in later windows.
- **Owner:** disable Cloudflare Web Analytics injection (P0-1); approve merge of `integration` → `main` (public deploy) after review.
