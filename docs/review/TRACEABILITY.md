# Independent requirements traceability matrix (review 2026-11-30)

Baseline: `spec/` (original archive, unchanged). Statuses: **PASS** complete and independently verified · **PARTIAL** · **FAIL** · **MISSING** · **UNVERIFIED** (exists, insufficient evidence) · **BLOCKED** (needs owner/hardware).
"Independently verified" means verified by someone other than the author (Astra fixtures, or this review's own browser/test evidence). Where the only evidence is the author's own tests, the status is at most PARTIAL/UNVERIFIED. Owner column: O = Opus, A = Astra, S = Sol.

This matrix **supersedes** the statuses in `docs/RELEASE_GATES.md`, several of which were inflated (see "Corrections" at the end).

## A. Hard constraints (spec 01)

| ID | Requirement | Implementation / files | Live route | Evidence | Status | Gaps / required work | Owner |
|---|---|---|---|---|---|---|---|
| REQ-01 | Apache-2.0, no ads/subscriptions/accounts | LICENSE, NOTICE, THIRD_PARTY_NOTICES.md | all | file review; no ads/accounts in code | PARTIAL | No SBOM; no automated license inventory of the full dependency tree | S (SBOM), A (review) |
| REQ-02 | Client-side only, Cloudflare Free static | wrangler.jsonc (assets only), _headers | labsound.org | deploy logs; `dist/asset-audit.json` (147 files, ≤2.63 MiB each) | PASS | Re-verify limits at release | A |
| REQ-03 | CPU-only dev, no GPU, no model APIs | all build/test on CPU host | — | CI + local runs | PASS (so far) | ML training not yet done; must stay CPU | S |
| REQ-04 | EN/ES full parity incl. expert content, errors, metadata | src/lib/i18n, src/content | all | `check:i18n` key/placeholder parity (837 msgs), hreflang e2e | PARTIAL | Key parity ≠ editorial parity; no independent Spanish review; ABX/experiment state is **lost on locale switch** (only Fourier/spectrogram persist); `formatHz` axis labels not localized | O, A |
| REQ-05 | Max fidelity, native-rate immutable decode, honest DAC | src/lib/audio, src/lib/playback | /lab, /audio-quality | Astra media fixtures (exact ints) | PARTIAL | No end-to-end digital null test through the playback graph; underrun stress missing; "experimental mode" path does not exist; device selection only via Firefox picker | S, A |
| REQ-06 | Personal audio never leaves device | no upload endpoints | /lab, /abx | e2e network audits (Lab, ABX, own-file ABX) | PASS (tested flows) | Re-run audit for every new flow (encoders, ML, provenance) | A |
| REQ-07 | Accessible normal navigation, 3D optional, no autoplay, real data | layout, islands | all | axe 34 scans, no-autoplay e2e | PARTIAL | No keyboard-only walkthrough, no screen-reader review; 3D view has no CPU/GPU numeric parity test; immersive mode absent (optional) | O, A |
| REQ-08 | Scientific neutrality, methods & limitations | /open-science, room "does not show" blocks | /open-science | content review | PARTIAL | Methods page lacks per-algorithm parameter tables, versioned method history, reproducible notebooks | A, O |

## B. Product design & UX (spec 03)

| ID | Requirement | Status | Evidence | Gaps | Owner |
|---|---|---|---|---|---|
| UX-01 | 3 distinct design prototypes (homepage, exhibit, challenge, Lab, settings, mobile nav each) + recorded selection | PARTIAL | docs/design/prototypes (homepage-only ×3), ADR-002, ADR-005 | Prototypes covered only the homepage; direction was later replaced after owner rejection | O |
| UX-02 | Original identity, not generic cards | PARTIAL | ADR-005 "Pop signal", screenshots | Homepage/museum index improved; **room interiors still share one template** (intro wall → depth switch → panels → "what this shows" → sources → related) — spec 05 asks each room for its own visual identity | O |
| UX-03 | Primary nav (8 items) + breadcrumbs, language switch, settings, keyboard shortcuts | PARTIAL | Base.astro | No global settings panel (volume/theme/depth/language in one place); keyboard shortcuts only in ABX/Lossy, undocumented elsewhere | O |
| UX-04 | First visit: hero from real signal, 3 CTAs, no-upload preview, lightweight | PASS (needs persona validation) | home | Hero is real Fourier synthesis; homepage JS 32.7 KiB gz | O |
| UX-05 | Beginner/Challenge/Lab/Expert flows | PARTIAL | — | Lab expert flow lacks interval selection, linked graphs, exports; no "continue to explanation → blind test → back to analysis" state continuity | O, S |
| UX-06 | Progressive disclosure Explore/Understand/Investigate, same state | PARTIAL | DepthSwitch | Investigate is mostly extra paragraphs; needs derivations, parameters, raw data, numerical experiments per room | O, A |
| UX-07 | Contextual tooltips for every abbreviation, glossary links | MISSING | — | Glossary exists (30 terms) but no inline term links/tooltips | O |
| UX-08 | Responsive 390/768/1366/1920, both themes, no overflow | PARTIAL | e2e overflow sweep 390/768; review sweep (this review) | 1366/1920 & dark covered by review sweep; physical devices untested | O |
| UX-09 | Loading/failure/offline/unsupported-GPU/memory states | PARTIAL | localized errors | No offline mode, no memory-pressure handling, no visible loading skeletons for heavy islands | O, S |

## C. Bilingual (spec 04)

| ID | Requirement | Status | Gaps | Owner |
|---|---|---|---|---|
| I18N-01 | Localized routes, stable route ids | PASS | e2e 21 pairs | — |
| I18N-02 | lang/title/description/OG/canonical/hreflang/sitemap | PASS | e2e + sitemap | Structured data missing (SEO) | O |
| I18N-03 | All strings externalized, ICU plurals | PARTIAL | A few hard-coded strings found earlier (fixed: ABX "FLAC (lossless master)"); `formatHz` "k" suffix, BT table codec names fine; needs a CI lint for literals in TSX | O |
| I18N-04 | Locale switch preserves state incl. mid-challenge | FAIL | ABX/Spot/Perception/Loudness experiment state lost; spec explicitly requires "without losing answers or changing randomization" | O |
| I18N-05 | Natural Spanish, scientific nuance reviewed | UNVERIFIED | No independent editorial review | A (review), O |
| I18N-06 | Language coverage report in release audit | MISSING | — | O |

## D. Museum (spec 05) — 12 rooms

| Room | Status | What exists | Missing vs spec | Owner |
|---|---|---|---|---|
| E01 Waves | PARTIAL | 2 tones, presets, beats, cancellation, wavelength list | Standing waves; optional 3D pressure-field illustration; sampling controls in expert mode; distinct visual identity | O |
| E02 Fourier | PARTIAL (strong) | mixer, phasors, line spectrum, Gibbs (measured), DFT leakage lab, coefficient export | Inverse reconstruction demo; FFT-size time/frequency trade-off visual; identity distinct from other rooms | O |
| E03 Frequency Universe | PARTIAL | real STFT 2D + 3D, cursor, slice, settings | Playback cursor sync/seek from graph; band isolation/filter; overlays & differences; onset annotations; 3D is not quantitatively linked; no data table alternative | O, S |
| E04 Digital Microscope | MISSING | content written (unpublished); Sol W2a engine partial, uncommitted | everything interactive | S (engine), O (room) |
| E05 Lossless | MISSING | content written; Sol W2a toy coder + FLAC stats partial | real FLAC encode/verify in browser, entropy viz, levels | S, O |
| E06 Lossy | PARTIAL | real codec compare, aligned, level-matched, residual, spectra, ABX hand-off | masking demo, pre-echo annotation, stereo differences, transform/bit-allocation explainer, interval selection | O, S |
| E07 DSD | MISSING | — | DSF/DFF parser, 1-bit viz, ΔΣ model, decimation, filtered playback | S, O |
| E08 Loudness Illusion | PARTIAL (good) | randomized preference rounds, meters, K-curve | gating/integration interactive explainer; peak oversampling demo | O |
| E09 Perception | PARTIAL | pitch & gap staircases, masking demo, HF tones | stereo localization; temporal masking; record conditions beyond free text | O |
| E10 Stereo | MISSING | content written; Sol W2a stereo lib partial | everything interactive | S, O |
| E11 Mastering | MISSING | — | EQ/compressor/limiter DSP, experimental-mode isolation, level-matched compare | S, O |
| E12 Hardware | PARTIAL | chain with evidence labels, voltage calculator, BT table | link to live diagnostics per node beyond browser; OS guides inline | O |
| Curriculum matrix (concept → exhibit → control → fixture) | MISSING | — | required by spec 05 shared requirements | O, A |

## E. Audio engine & fidelity (spec 06)

| ID | Requirement | Status | Evidence | Gaps | Owner |
|---|---|---|---|---|---|
| AE-01 | Immutable source descriptor, native-rate decode | PARTIAL | decode.ts, Astra fixtures | Float vs int representation documented; descriptor lacks decoder-consumed-delay record per ADR-003 | S |
| AE-02 | Capability matrix incl. ALAC, WavPack, DSF/DFF, Opus/Vorbis/AAC | PARTIAL | FormatMatrix (live decode test) | ALAC, WavPack, DSF/DFF missing; encoding column absent; WebCodecs path absent; Firefox/WebKit unverified | S |
| AE-03 | Lossy delay/padding: no double trimming | UNVERIFIED | trimPlan matches browser output length against hypotheses | Only exercised in Chromium; needs Firefox/WebKit fixtures + FFmpeg reference comparison per codec | S, A |
| AE-04 | One shared AudioContext + common worklet transport | PASS (author) / UNVERIFIED (independent) | session.ts, worklet tests | Astra integration review pending | A |
| AE-05 | Sample-synchronous switching, linear crossfade (ADR-004), duplicate X slots | PARTIAL | unit null test (identical buffers) | End-to-end captured null test through real AudioContext (OfflineAudioContext render of the worklet graph) missing | S, A |
| AE-06 | Modes: pure / scientific / experimental, no stale processing | PARTIAL | pure + scientific exist | Experimental mode absent (needed for Mastering); no test that returning to pure clears effects | S |
| AE-07 | SRC quality & reference tests across advertised ratios | PARTIAL | Astra: 48→96 kHz pass/stop tests | Other ratios (44.1↔48, 192→48, 88.2) not in independent suite | A |
| AE-08 | Underruns, device change, interruption → invalidate trials | PARTIAL | events wired; ABX invalidates on route change | No stress test under GPU/decoding load | S |
| AE-09 | Audio Quality Center, setSinkId where supported | PARTIAL | QualityCenter.tsx | Chromium `setSinkId` path needs a real device list (requires permission semantics review); no sample-rate mismatch guidance using reported rates | O, S |
| AE-10 | DSD parsing, filtered decimation, no unfiltered output | MISSING | — | P1 | S |
| AE-11 | Hearing safety: opt-in, conservative levels, stop always | PASS (tested flows) | no-autoplay e2e, stop-all bus | Re-verify for new rooms | O |

## F. Audio Lab, alignment, loudness, ML (spec 07)

| ID | Requirement | Status | Gaps | Owner |
|---|---|---|---|---|
| LAB-L1 | Prepared examples: choose recording & versions, inspect/hear | PARTIAL | Lab "use sample" loads one master only; version comparison lives in Lossy room, not Lab | O |
| LAB-L2 | Import one file → generate lossy/lossless variants locally | MISSING | Needs browser encoders (WebCodecs Opus/AAC where available; WASM MP3/Vorbis/FLAC with license review) | S, A |
| LAB-L3 | Import ≥2 recordings, match/align/suitability, compare, ABX | PARTIAL | 2 files only; no interval selection, manual correction, drift, linked graphs, residual playback, exports | S, O |
| LAB-UI | Linked waveforms/spectrograms/overlays/difference/phase/stereo/dynamics/sample view; CSV/JSON/image export | MISSING (mostly) | single spectrogram + table today | O, S |
| ALN-01..06 | Fingerprint coarse search, fine xcorr, drift, provenance status, ML ranking | PARTIAL | fine xcorr validated; no fingerprint coarse search, no drift, no edit detection; periodic ambiguity correctly flagged | S, A |
| LOUD-01 | BS.1770-5 on same interval, constant gain, remeasure ≤0.1 LU | PARTIAL (verified slice) | Astra NumPy+FFmpeg vectors pass; full EBU 3341/3342 suite, multichannel not done | S, A |
| ML-01 | CPU-trained model contributing to matching/confidence, source-level splits, baseline comparison, model card | MISSING | P1 | S, A |
| PROV-01 | Lossy-provenance analyzer with abstention, natural band-limit negatives | MISSING | P1 | S, A, O |

## G. Challenges, library, profiles, safety (spec 08)

| ID | Requirement | Status | Gaps | Owner |
|---|---|---|---|---|
| CH-01 | Casual games (9 listed) | PARTIAL (1/9) | Spot the compressed only | O, S |
| ABX-01 | Fixed N, crypto RNG, no clues, exact stats, invalidation | PARTIAL | Verified by tests; missing: identical-signal null trials, locale-switch state preservation, Astra leak audit of timing/state | A, O |
| ABX-02 | Personal files | PASS (new) | e2e own-file ABX + Lab hand-off | — |
| LIB-01 | ~24 clips, real legally redistributable recordings + synthetic | PARTIAL (8/24, all synthetic) | Real CC0/CC-BY recordings with verified recording rights | S (pipeline), A (license audit), O (curation) |
| PROF-01 | Multiple equipment profiles, versioned import/export/delete, migration | PARTIAL | Results store exists; profiles absent | O |

## H. Visualization & performance (spec 09)

| ID | Requirement | Status | Gaps | Owner |
|---|---|---|---|---|
| VIZ-01 | WebGPU renderer + CPU/WASM compute fallback + 2D | PARTIAL | WebGPURenderer for 3D view only; **no GPU compute** | S |
| VIZ-02 | GPU compute (batched FFT/STFT/xcorr) with CPU parity tests and benchmarks | MISSING | P1 | S, A |
| VIZ-03 | Workers for decode/analysis/ML, cancellation, progress | MISSING (Sol W2b partial, unmerged) | P1 | S |
| PERF-01 | Homepage JS ≤200 KB gz, LCP/INP/CLS targets | PARTIAL | JS 32.7 KiB; LCP/INP not measured on representative devices | S |
| PERF-02 | Memory/cleanup/cancel under repeated imports | MISSING | — | S |

## I. Architecture, security, licensing, SEO (spec 10, 11)

| ID | Requirement | Status | Gaps | Owner |
|---|---|---|---|---|
| SEC-01 | Parser fuzzing & malformed regression | PARTIAL | malformed unit tests exist; no fuzzing | S, A |
| SEC-02 | CSP/COOP/COEP/headers verified on deployed origin | PARTIAL | verified by curl once; not in CI | S |
| SEC-03 | Dependency audit gate, SBOM | MISSING | — | S |
| LIC-01 | Codec/WASM/model/font/audio license inventory | PARTIAL | fonts/runtime libs listed; AAC distribution question open | A |
| SEO-01 | Genuine localized content for key queries (FLAC vs MP3, ABX test, spectrogram, …), structured data | MISSING | — | O |
| SEO-02 | robots/sitemap/canonical deployed | PASS | live check | — |
| CI-01 | CI: tests, i18n, build, audit, e2e | PASS | GitHub Actions green | Add Firefox/WebKit, header test, npm audit | S |

## Corrections to previous self-assessment (docs/RELEASE_GATES.md)
- **AC-04 "PASS"** → PARTIAL: prototypes covered only the homepage; room interiors are templated.
- **AC-16 "PASS (protocol)"** → PARTIAL: no null trials; experiment state is lost on locale switch; independent leak audit pending.
- **AC-17 "PASS"** → PARTIAL: 8 of ~24 clips, none are real recordings.
- **AC-26 "PASS (ABX)"** → PARTIAL: no equipment profiles.
- **AC-25 "PASS (slice)"** → PARTIAL: no structured data, no genuine content for practical queries.
- **AC-13 "PASS (operators tested)"** stays PARTIAL until SRC ratios beyond 48↔96 are independently tested.
- Overall: **0 of 28 acceptance rows meet the spec's full definition of done**; 4 are PASS for their current scope (AC-02, AC-06 for WAV/AIFF/FLAC, AC-20 for tested flows, AC-24).

## Progress on `integration` since review start (evidence-backed; not deployed)
| ID | Before | Now | Evidence |
|---|---|---|---|
| I18N-04 locale switch keeps experiment state | FAIL | PARTIAL — ABX fully preserved (answers, hidden assignment, index; own files re-verified by SHA-256). Casual games/Loudness/Perception still reset. | e2e "ABX survives a language switch", unit snapshot/restore |
| E03 linked transport | missing | playhead + click/Enter seek | e2e "Frequency Universe: playback drives…" |
| LAB-L1 prepared versions in Lab | PARTIAL | PASS (scope) — recording + two versions, compare, ABX hand-off | e2e workflow A |
| LAB-UI selection/linked/export | MISSING | PARTIAL — waveform overview + selection loop, linked spectrogram, interval loudness/avg spectrum, JSON/CSV | e2e workflow A (CSV 2049 bins) |
| LAB-L2 generate variants | MISSING | MISSING (shown honestly as "in preparation") | — |
| UX-02 distinct room identity | PARTIAL | PARTIAL+ — per-room stages, regression fix of room colours | screenshots, axe 44/44 |
| UX-06 Investigate depth | PARTIAL | PARTIAL+ — method cards (equations, parameters, tests, limits) in all 7 live rooms | MathML render check |
| UX-07 inline term help | MISSING | PASS (static text scope) | e2e inline glossary |
| CH-01 casual games | 1/9 | 4/9 (Spot, Guess the codec, Frequency hunter, Audio memory) | e2e games |
| ABX-01 null trials | missing | identical-signal null option with explanation | e2e |
| PROF-01 equipment profiles | PARTIAL | PASS (scope) — IndexedDB v2 additive migration, active setup tags results, per-setup summaries, export/import | unit (fake-indexeddb), e2e |
| SEO-01 genuine content + structured data | MISSING | PARTIAL — 3 bilingual guides incl. measured table; Article/Breadcrumb JSON-LD | build + JSON-LD parse |
| AE-03 lossy delay | UNVERIFIED | Chromium PASS (56/56 lag 0); Firefox FAIL for MP3 (576 samples) → Sol; WebKit via CI | evidence/pairs-*.txt, xbrowser suite |
| Science corrections | — | S-1 noise-bin formula fixed; S-5 floor disclosed; S-6 display-scale caption; S-8 residual context | SCIENTIFIC_AUDIT.md |
