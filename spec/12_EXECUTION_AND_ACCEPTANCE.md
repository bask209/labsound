# 12 — Execution, tests and release gates

## Milestones (incremental, not parallel feature sprawl)

M0 Discovery: inventory CPU-only host/repo, actual subagent availability, research citations/current versions, dependency licenses, static limits, ADRs, interfaces, three design prototypes, bilingual schema, risk register, work packages. Probe native-rate decode, Web Audio routing/context, WASM artifact sizes, CPU ML feasibility, headless rendering and real-data spectrogram. Stop expensive architecture choices until probes establish feasibility.

M1 Vertical slice: polished bilingual homepage and navigation, language switch, global audio settings, Fourier Factory, real one-source FLAC/MP3 comparison (or explicitly labeled validated available codecs), aligned/level-matched playback, linked 2D/3D spectrogram, short working ABX, independent numerical fixtures, static preview. Validate UI via screenshots and test interactions. This slice establishes quality before mass production of exhibits.

M2 Audio foundation: format capability matrix, immutable source decode, exact lossless checks, worklet and SRC, DSP reference package, alignment/delay handling, loudness/true peak, device diagnostics, memory management. Prioritize supported codecs with evidence. Audio Lab multi-file flow, residuals, advanced controls and exports. Do not silently replace real decode with simulations.

M3 Museum and challenges: complete Wave Room, Digital Microscope, Lossless/Lossy Compression, Frequency Universe; curated original/licensed 10–15 s samples, formal and casual ABX, profile/results export, safe audio. Cross-review Spanish and scientific clarity. Expand remaining rooms only after this standard is demonstrated.

M4 ML: CPU dataset generation, train/eval/holdout, deterministic baseline, validated ML for candidate ranking/confidence, local inference and provenance analyzer with abstention. Publish reproducibility, model cards, sizes and benchmark results. Revisit if no improvement; don't ship decorative ML.

M5 Full museum: DSD World, Loudness Illusion, Human Perception, Stereo Space, Mastering Studio, Hardware Room; complete bilingual content, advanced math and references, integration with Lab. Test high-rate/chunked audio and DSD conversion. No claim of native DSD browser output.

M6 Hardening: full scientific, security, dependency/codec licensing, bilingual content, accessibility, UX, performance and free-tier audits. Static preview, deploy and rollback instructions. Test representative real client hardware if authorized; record gaps. Public deploy only with owner's explicit approval and credentials.

M7 Optional native companion: independent proposal after stable web release; owner approval, hardware validation, security audit and license assessment before shipping. Does not block browser-only launch provided browser limitations are prominent.

## Acceptance matrix (minimum evidence)

| ID | Requirement | Verification / evidence |
|---|---|---|
| AC-01 | Free and open | LICENSE/NOTICE, SBOM, runtime dependency license review; no accounts, ads, paywalls, paid services |
| AC-02 | CPU-only | Clean build, tests, model training/export on actual CPU host; resource report; no dedicated GPU dependency |
| AC-03 | EN/ES parity | Route/dictionary/content coverage CI; real bilingual screenshots; locale change preserves state; science and safety editorial review |
| AC-04 | Original design | 3 prototypes, recorded selection, polished responsive final screenshots and interaction review; no generic placeholder experience |
| AC-05 | Navigation | All advertised tools/exhibits accessible directly; immersive mode optional; keyboard/mobile/reduced-motion tests |
| AC-06 | Exact reference | Integer lossless equality with independent fixture; original sample rate/metadata unchanged; 32-bit PCM precision handled honestly |
| AC-07 | Codec support | Verified capability matrix and real decode/encode tests; correct unsupported errors; manifests and actual versions |
| AC-08 | Playback | Common clock, validated switch/seek/loop, no unintended effects or conversion, true-peak headroom, worklet underrun stress results |
| AC-09 | DAC honesty | Real output API capability/diagnostic tests; OS instructions both locales; unverified hardware clearly labeled; real DAC evidence separately if available |
| AC-10 | DSD | Raw bitstream/parser fixtures, filtered PCM conversion verification, native-rate/chunked analysis; no unfiltered or falsely native output |
| AC-11 | Alignment | Known integer/fractional offsets, gain, delay/padding, polarity, channel changes, drift, repeated patterns, unrelated recordings; uncertainty and manual correction |
| AC-12 | Loudness | Independent BS.1770 reference/test vectors; same interval, constant gain, remeasurement, <=0.1 LU target for applicable cases and no clipping; documented exclusions |
| AC-13 | DSP | FFT/STFT/phase/quantization/filtering/SRC reference tests with units, tolerances and independent algorithms |
| AC-14 | Visualization | Real linked time/frequency data, identical comparison scales, legends, accessible 2D fallback; CPU/GPU numerical agreement |
| AC-15 | Museum | All 12 advertised rooms have interactive educational and expert modes, safe audio if used, tests and both locales; no dead buttons |
| AC-16 | Formal ABX | State-machine/randomization and exact statistics tests; common playback, no format clues, fixed trials, no optional stopping claims |
| AC-17 | Samples | Legally redistributable 10–15 s clips, license and encoding manifests, common verified master, matching and loudness evidence |
| AC-18 | ML | CPU training logs, source-level splits, held-out performance, model calibration/abstention, baseline comparison and browser/offline agreement |
| AC-19 | Provenance | Natural band-limited hard negatives, calibrated evidence or inconclusive, no definitive fake claim |
| AC-20 | Privacy | Request intercept audit and local file/profile delete/export tests, no private content sent externally |
| AC-21 | Security | Malformed/fuzz regressions, resource bounds, CSP and dependency review, no unresolved critical flaws |
| AC-22 | Accessibility | Automated scans plus keyboard/manual review, graph alternatives, focus/contrast/reduced-motion, WCAG target findings |
| AC-23 | Performance | Actual asset sizes, memory/cancel/cleanup, fallback, playback under load, representative timing evidence; physical test gaps explicit |
| AC-24 | Free hosting | Verified current Cloudflare limits, build size/count CI, static route/header tests, no paid products, preview/dry run evidence where available |
| AC-25 | SEO | Localized static metadata, reciprocal hreflang/canonical/sitemap, meaningful accessible HTML lessons, no duplicate or filler pages |
| AC-26 | Results | Local profile/import/export/delete, versioned schema, non-clinical interpretation, both locales |
| AC-27 | Open science | Public method pages, reference fixtures, training scripts/weights/licenses, audit and limitations, reproducible commands |
| AC-28 | Release | Fresh clone instructions, CI passes, integration review, rollback, explicit outstanding issues, owner authorization for public deployment |

## Test strategy

Unit: math, coordinate conversions, exact sample representations, metadata, stats, i18n formatters, state machines. Reference scientific fixtures: impulses, bin/off-bin sine, multitone, chirps, noise, silence, extrema, DC, phase, known delays/drift, clipping, channel layouts, DSD known density, lossless/lossy encodings. Generate independent expected results via trusted reference tools/NumPy or standards fixtures; don't compute expected using same code under test. Set tolerances before tests; justify platform/float differences. Include file corruption and large-data tests. Integration: decode -> align -> compensate -> analysis -> playback -> ABX -> export; local-only network; locale changes; worker cancel/device change; unsupported GPU fallback; no stale effects between modes. End-to-end: routes, mobile/tablet/desktop, error paths, both locales, formal ABX UI clues, accessibility, safety, offline cache where advertised. Statistical validation: independently check binomial tail, randomization distribution and state invariants; not claim statistical rigor solely from approximate distribution testing. Visual: actual browser screenshots and manual critique; no screenshots with fake data presented as working feature. Performance: CPU timings, memory, build sizes, real client where available. Separate simulated/software tests from physical DAC/GPU measurements.

## Definition of done

Every advertised feature is real, integrated, usable and bilingual; no placeholder data, unlocalized strings or mocked model results. Each acceptance row has pass/fail/blocked/not applicable and links to actual evidence/commands. A blocked hardware verification remains unverified in UI and audit. Failed scientific/security/license/free-tier gates block claims or release of the affected capability. No irreversible deploy without approval. Partial release is allowed only with clear scope and owner-facing gap list, not by pretending full scope done. Opus produces final owner report: what works, what was measured, deviations, limitations, pending hardware/domain decisions, build and deployment instructions, and reviewer signoffs.
