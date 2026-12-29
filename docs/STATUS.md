# LabSound: live status (owner-facing)

_Last updated: 2026-12-09. Last full gate on b08d5da: i18n 1627, unit 697, Chromium 305 passed / 14 skipped, Firefox 211 passed / 8 skipped / 1 known flaky, 0 failed. Astra A17: RELEASE-READY. CI green on 9e5595a. Owner hardware tests (Arc 130V, RTX 5080): no blockers. Deployed to main on 2026-12-09 with owner approval. **Production** (labsound.org, from `main` 26e4aed) = the pre-review release. **`integration`** (draft PR #1) = all review and phase-2 work, not deployed. Merging into `main` deploys automatically and needs the owner's approval. Detailed per-item status: docs/review/PHASE2_DELTA.md._

## Round 6 improvements (2026-12-29)
Findings came from an engineering audit (Astra 6.3), four testers (first visit, accessibility, speed and resilience, content) and web research; every fix has a test unless noted.
**Sound:** one volume setting for all sound, and mute is exact digital silence. A sound played while muted never counts towards an answer. Stop cancels a melody that is waiting to start. The Lossy room keeps its place at any output rate. The Wave Room tones no longer dip once a second.
**Audio Lab and blind test:** "bit-identical" only when the integer samples of both whole files match; a zero difference is reported as exactly zero; the blind test uses the part that was compared; cancelling a resume keeps the saved trial; exports name the right pair; backups are limited to 64 MiB and 100,000 entries. The file summary says whether past compression was checked. Letter shortcuts can be turned off (WCAG 2.1.4).
**When something fails:** a part of the page that cannot load shows a notice with Reload; a download that stalls for 20 s or loses its connection says so and can be retried.
**New pages:** the headphone and speaker test (below) and lessons for teachers (`/en/for-teachers`, `/es/para-docentes`): three timed lessons with student and teacher sheets to print, and links to NGSS, the England curriculum, AQA, the Spanish decrees and Colombian standards, read on 2026-12-29.
**Deployment:** the build that CI tested is the one published; script files of releases from the last 14 days stay available for open tabs; every page, header and script file is checked after publishing; HSTS for 30 days without subdomains. CI runs the browser tests in eleven parallel jobs (10 minutes on `main`, 25 to 28 before).
**Decided against:** splitting the text by language in the browser (about 60 KB compressed per first visit). It needs top-level await in a module that several islands import at once, a pattern with reported Safari problems (from general knowledge, not tested here).
**Not verified:** iPhone behaviour, real screen readers, printing on paper, anything by ear.

## Round 5 improvements (2026-12-28)
**Games show the answer:** after each round of Spot, Guess the codec, Beyond CD, Stereo detective and Volume illusion there is a picture computed from the samples just played (`src/lib/games/reveal.ts`, checked in `tests/unit/game-reveal.test.ts`). In the first three the difference can also be heard on its own; Beyond CD raises it by a stated amount that keeps it at least 22 dB below the music and its peaks under -18 dBFS. Every round-based game marks the run, and the share card uses the game's colour and the run.
**Guides:** hi-res vs CD, LUFS, and fake FLAC, in both languages, each with a game inside the page and named sources for outside figures; share images; links from the matching rooms and from the Lab's lossy-history check. Outside figures: the 276 of 554 and 52.3% results are cited through press reports, because the papers themselves were not accessible.
**Phones on their side:** compact headings and game stages. The ABX page no longer opens scrolled past its title.
**Faults found and fixed on the way:** Beyond CD converted on the main thread and froze a slow phone for seconds (4.3 s with the processor slowed 4 times; now a worker, under 0.2 s). In a browser without an AAC decoder, Spot failed for good on its third pair; it now uses the nearest format the browser can play and names it, and Guess the codec skips formats it cannot decode.
**Firefox and the accessibility scan:** scanning a finished Spot round with axe crashes Firefox on the CI runner (signal 11; 100 of 120 runs with the scan, 0 of 120 without it, 60 of which played the difference). The scan of these pages therefore runs in Chromium and WebKit only.

## Headphone and speaker test (2026-12-29)
`soundCheck` (`/en/headphone-speaker-test`, `/es/prueba-audifonos-altavoces`): left and right, one side inverted, eight low tones, eight high tones, and a flash with a click; then what the answers mean for the stereo games, the bass and the blind ABX test. Sounds are made at the output's own rate (`src/lib/soundcheck/sounds.ts`), the rules that turn answers into findings are in `result.ts`, both checked in `tests/unit/soundcheck.test.ts`. Nothing is stored. The flash comes when the click leaves the browser's own buffer, so what looks late is the way through the system, a wireless link and the air.
Not verified by ear on real equipment: a phone held upright, a swapped speaker wire, Bluetooth headphones.

## Round 4 improvements (2026-12-28)
**Ear Tricks / Trampas para el oído** (`challenge.tricks`): twelve short sounds that fool the ear, one per screen. Listen, answer, and the play disc opens to show the picture of what really played, with one action that takes the trick apart. Sounds are generated on the device (`src/lib/tricks/sounds.ts`, checked in `tests/unit/tricks.test.ts`), the pictures are computed from the same samples, and only the list of opened tricks is kept (`labsound.tricks`, removed by Delete all results). Entrances on the home page, the games hub and the Perception room.
**Rooms:** on wide screens Wave Room, DSD, Hardware, Loudness, Lossy, Perception and Mastering open with their subject at full size. **Games:** a picture on every start card, four more games under each game, a compact hub on phones, files chosen before a page is ready are kept, and starting a sound in one tab stops the other LabSound tabs.
Not verified by ear on real phones: masking, missing low tones and the endless rise depend on the speaker.

## Round 3 improvements (2026-12-27)
Six tester runs (visitors, designer, Lab user, speed) and five fix lanes. Main changes: plain answers in the Audio Lab and an automatic 30-second comparison for long pairs; loudness measured 8 to 20 times faster with identical results (`src/lib/loudness/truePeak.ts`, checked against the direct method in `tests/unit/true-peak.test.ts`); about half the idle work in the Wave Room; Try again after a lost connection in every room; one share image per page and language; the daily puzzle follows the visitor's date.

## Phase 3 (owner addendum 2026-12-02, spec/15) — live tracker
Status words: **implemented** (code exists) → **integrated** (on `integration`) → **verified** (independent audit or test evidence named) → **release-ready** (no open blocker) → **deployed** (on `main`/labsound.org). Nothing below is deployed.

| § | Item | State | Evidence / owner |
|---|---|---|---|
| 1 | Reconciliation vs external review (a880375) | **done: A17 RELEASE-READY** | A13 → A15 → A16 → A17 in docs/review/. Round 4 (d8934e9) closed A13; round 5 (81f8d50) closes A15: unreleased v2 snapshots discarded (production never had ABX resume), Delete all erases run records, live export, blocked-upgrade notices, two-visit expiry, orphan-key cleanup. A17 cleared all six A15 findings in both engines; b08d5da (Opus) adds Delete all for unfinished runs, accurate Leave retention text and a waiting notice behind upgrades |
| 2 | UI SDK evaluation | **decided: defer (ADR-008)** | Sol `wp/uisdk-eval`: 3 prototypes (native / Web Components / React compat), +61 KB gzip startup for the SDK, React path cannot prerender, 0 underruns; Lab workspace builds on native Preact |
| 3 | Dev-only agent bridge | **evaluated, not merged** | snapshot/query/act with redaction + deny-by-default allowlist, absent from production (0 hits / 159 files); ADR-008 rules |
| 4 | Room identity | **integrated** | compact heroes, each room's mathematics as its signature, per-room surfaces (ce6c901); axe light/dark pass |
| 5 | Museum atlas + six guided journeys | **integrated, tested** | 75e8906; e2e EN+ES Chromium+Firefox, axe |
| 6 | Audio Lab professional workspace | **integrated, tested** (51506c4) | Sol `wp/sol-ws`: files · stage · tabbed inspector, splitters, spectrogram zoom/pan linked to waveform, lit display stage in both themes, readout fits 1440×900, keyboard help disclosure; axe 0 in EN/ES light/dark. Polish left: small inspector tab labels, unlabelled viewport vs selection on the waveform |
| 7 | Meaningful 3D (Fourier helix, DSD noise-shaping landscape, stereo phase space) | **integrated, tested** (1d8e7dc) | auto-framed scenes, one disposable WebGL context per scene, 2D fallback on context loss (EN/ES notice), 0 underruns, p95 frame 28–46 ms; WebGL checks probe-skip on this host (SELinux blocks SwiftShader JIT), run in CI under xvfb. Sticky header made opaque (ce6dbfb) |
| 8 | WebGPU integration + visitor diagnostic | **integrated, tested** | b75ad01: parity-verified GPU display only, CPU authoritative, CPU-only switch, EN/ES diagnostic with local JSON export (analytics off); real-GPU run pending (owner RTX 5080) |
| 9 | ML improvements with a sealed fresh test set | **integrated, tested** (73a788c) | v2 frozen (weights 18bb6230…d241 / 90296e29…0aa7, unchanged); sealed set evaluated once (docs/ml/SEALED_EVALUATION.md): matching v2 P/R 100%, 0 false matches; provenance v2 0/56 false alarms, recall 50% [33–70], abstains on ~half. A10 fixes: model cards with EN/ES rights disclosure on Open Science, Lab confidence text + card links, fail-closed dev source identity |
| 10 | Library to ~24 excerpts | **integrated, tested** (c73074f) | Astra A8 licence audit: 7 real recordings published (piano Bach/Ishizaka, Spanish guitar, Figaro orchestra + flute/trumpet stems as mono-with-bleed, jazz CC BY, Xedone never a reference) with CREDITS.txt and caveats; 5 held for rights (Scarlatti K10, BWV 1001, Suk, de Nava 1907, Clark 1913) and rain pending the owner's listening check. Squash-merged so held audio never entered `integration`. Gate: unit 653, Chromium 194, Firefox 114. Freesound charango/cajón need the owner's login. **Owner: delete remote branch `wp/opus-lib`** (contains held recordings) |
| 11 | Analytics isolation | **superseded** | ADR-010 (2026-12-21): no analytics script on any page; the beacon is refused by CSP everywhere |
| 12 | ALAC/WavPack, null tests, continuity under load, hardware validation | **integrated, tested** | f56516f: ALAC + WavPack decoders (PCM = FFmpeg on 9 fixtures), destination digital null (Chromium + Firefox), 0 underruns under encode + 3D load, hardware check with local export; physical DAC transparency still needs an external measurement |
| 13 | Visitor-journey testing EN/ES | **done** | A14 (96 journey checks) → A16 cleared 8/10 P1 + 4/4 P2; last 3 wording P1s fixed (8ad426f) and CLEARED by A17; creative polish C1–C6 merged (1e3a571) and measured by A17; A17 journeys: 48/48 width checks, 1,511 loopback-only requests |
| 14 | Release report | **final, awaiting owner** | docs/review/RELEASE_REPORT.md: recommendation RELEASE, no blockers, rollback path and owner decisions listed |

## Agents actually used (verified, not assumed)
| Role | Model (actual) | Mechanism | Delivered |
|---|---|---|---|
| Supervisor, creative director, integration | Claude Opus 5.5 | this session | design system, every room UI, content EN+ES, journeys, analytics/privacy, Cloudflare configuration, CI, docs |
| Astra (independent architecture/science) | `gpt-6.2-astra` (Codex CLI 0.172.0, xhigh, read-only) | `codex exec` | earlier: reference fixtures, architecture review, ADR-003. **Phase-2 audits A1–A5 done.** A4 findings all fixed (ABX blinding + sealed resume, GPU admission/retry, LAME source, DSD descriptor). **A5 (release review: licences, analytics/privacy, Cloudflare fit, EN/ES UX at 390/1366 px): 0 P0, 6 P1, 6 P2** — Opus items fixed (phone menu name, ABX trial reflow, inspector wrap, privacy copy, stricter analytics checks); Sol items merged. **A6 (re-verification of A5 on its own reproductions): all A5 reproductions closed; 0 P0, 3 P1, 11 P2 new or residual — all fixed and merged except the LAME byte-for-byte rebuild (needs Emscripten 2.0.8) and the owner's analytics decision.** |
| Sol (engine) | `gpt-6.2-sol` (Codex, xhigh, workspace-write) | `.worktrees/` per work package | earlier: DSP/media engine. **Merged: W2a, WP-FX (Firefox MP3), DSD engine, Mastering DSP, AAC timing fix (Astra A1 P0), ML matching + provenance, A2 display/parser fixes, browser encoders, A3 DSP fixes, WebGPU compute (not yet wired to rooms).** Also merged: analysis worker pipeline (W2b), A4 fixes. **Merged 2026-12-02: WP-A5LAB** (version race, off-thread spectrum + workspace memory budget, pair-keyed comparisons, filename labels, LAME notice), **WP-A5LIC** (notices from the shipped client+worker module graph, /LICENSE.txt, /NOTICE.txt, /models/LICENSES.txt, repacked codec source, credits), **WP-A6LAB** (Clear/remove stops and releases playback PCM, comparison retry when memory frees, JSON export gated on finished analyses) and **WP-A6LIC** (strict notice provenance with negative tests; notices integration in the root Astro config, so dev and build serve the licence files). |
| Claude subagents | general-purpose | Agent tool | recording-licence research; Cloudflare Free documentation research |

Codex packages run via `.worktrees/prompts/runone.sh` (one package per worktree, parallel), retrying every 15 min while a usage limit is in effect. No usage cap (owner, 2026-12-01).

## Implemented on `integration` (tested; not yet in production)
- **A6 fixes (2026-12-02):** a player that loses the shared engine drops its dock and controls, and the ABX test re-prepares its own slots if another player took over (A6 P1: the dock could replace reference A mid-trial). The sound pad no longer starts after release or blur when audio was slow to start. Docked-player focus stays visible and survives the end of playback. The phone Stop button is 44 × 44. ABX discloses a known mono output and records the output layout with results. Privacy copy now states when resume storage starts, the full hashes, what results contain, and the observed analytics fields. Analytics checks need positive, same-page-view evidence. Each new e2e regression was confirmed to fail on the old code.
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
- **Cloudflare Web Analytics:** dropped on 2026-12-21 (ADR-010); before that, a narrow CSP exception (ADR-006/007).
- **Docked player (new):** a playing clip keeps pause/position on screen after you scroll away (phones especially).
- **Tests:** 556 unit/reference tests; 158 Chromium e2e, including axe WCAG 2.2 AA scans, 390 px phone regressions and privacy network audits (no exceptions since ADR-010). **Cross-browser: the full site suite passes in Chromium, Firefox and WebKit (Safari's engine) in CI** (blocking job; virtual audio device on the runners). It found and we fixed two real bugs: stereo refused on mono/unknown output devices (all playback broken in WebKit) and a homepage sound-pad start race. CI's `npm audit` gate was failing on a new `ws` advisory (dev tooling only) — fixed with an override.

## Applied to the live Cloudflare zone (infrastructure only, reversible)
- Always Use HTTPS.
- Minimum TLS 1.2.
- `www` → apex 301.
- DNSSEC: **active**, DS published and validated by `delv` (2026-12-01 12:00).

Details and rollback steps: docs/infrastructure/CLOUDFLARE_FREE.md.

## Not done (honest)
- WebGPU compute is merged but not used by any room yet, and its numeric parity is unverified (no real GPU adapter in this environment).
- LAME `mp3.wasm` has not been rebuilt byte for byte from the shipped source (needs Emscripten 2.0.8; relink steps are documented in /sources/README.txt).
- WebKit runs only in CI (the dev host lacks its system libraries).
- AAC encoding only where the browser exposes it (not in Playwright's Chromium).
- ALAC and WavPack formats.
- Real-recording public library (9 recordings fetched for local training only, pending licence audit).

## Needs the owner
- Approve or decline deploying `integration` (PR #1).
- **Analytics vs. privacy (A5 P1):** resolved by ADR-010 (2026-12-21): no analytics script runs on any page. A strict guarantee needs either no beacon on the Lab/ABX origin or moving private workflows to a beacon-free subdomain — your call.
- Whether `mp3.wasm` must be rebuilt from source and checked byte for byte before release (needs emsdk 2.0.8 ≈ 1 GB).
- Physical DAC/device validation (procedure in docs/review/RELEASE_READINESS.md).
- Licence decisions for the real-recording library after Astra's audit.

## Known limitations (also shown in the app)
- The browser cannot verify bit-perfect output, the OS mixer state or the volume.
- Lossy decoding depends on the visitor's browser.
- The public samples are still synthetic originals.
- There are no physical measurements yet.
