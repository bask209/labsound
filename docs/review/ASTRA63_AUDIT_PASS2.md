<!-- Codex Astra 6.3 (gpt-6.3-astra, reasoning effort high, read-only sandbox), second pass, owner-requested 2026-12-14.
     Audited production main bf7b15e, i.e. BEFORE the first hotfix (7f31ece). Kept verbatim below.

     Disposition (Opus):
     - Already fixed in 7f31ece: C1 (deploy trust), H1, H4 (gating case), H5 (refused), H7, H8, M5, L3.
     - Fixed on fix/audit2: N1 alignment agreement and end edits; N2 output peak protection; N3 volume preference for
       synthesized sounds; N4 playOnce stopped/completed and Audio Memory; N9 FLAC checksum verified/absent; N15 error
       codes never throw; N18 deploy only the tested tip of main; M1 48-hour limit for answered runs plus discardAbxRun.
     - In the UX lanes (ux/abx, ux/perception, ux/nav): N5, M10, H6, M1 UI, N4 in Perception, N22.
     - Fixed on fix/audit3 (2026-12-15; Sol gpt-6.2-sol at medium effort in five lanes, reviewed and integrated by Opus;
       L1 by Opus): H4 playback-rate verification; M2 strict import, statistics recomputed from trials; M3 atomic,
       non-destructive profile import; M4 equipment frozen at Begin; M6 probe measured on CPU; M7 contiguous windows,
       labelled coverage; M8 (already fixed, now tested); M9 standalone ABX memory admission; M11 worker CSP;
       N1 standalone ABX alignment gate; N6 L/R swap refused; N7 declared WAV speaker weights; N8 frozen preparation
       fingerprint on resume; N10 FLAC export reports rounding/clipping; N11 exhibits prepare without an AudioContext;
       N12 stale museum sources cancelled; N13 Lab Clear releases derived state; N14 equipment selection synced across
       tabs; N16 exact vs click-reduced loops, shared-EOF switching, formal ABX invalidated on late/underrun;
       N17 spectrogram probe keys; N19 backup round-trip limits; N20 Nyquist phase; N21 dither/true-peak text;
       N23 tests enforce their claims; L1 actions pinned to SHAs; L4 GPU skips explicit, no fixed sleeps;
       L5 wider Firefox/WebKit coverage; L6 licensing inventory.
     - Open: none from this audit.
     - L2 refuted by this pass. -->

# LabSound — independent production audit, second pass

**Verdict — Hold the scientific-validity claims for formal ABX, and ship a forward-compatible privacy and playback hotfix. The local audio architecture is substantially sound, but several reproducible failures can invalidate listening comparisons or contradict explicit user assurances.**

Audited revision `bf7b15e4629d405972ff611ab5ab4da72f1f4743`.

I found **no confirmed Critical defect**. The most consequential findings concern playback levels, audio that survives Stop All, misleading alignment confidence, ABX material identity, fingerprint retention and deployment authorization.

I did not establish a personal-audio upload path, an ordinary-interface disclosure of X, or an actual production compromise.

## 1. Scope, methodology and evidence

I read the first-pass report in full before re-verification. I then inventoried and processed the complete contents of 374 tracked files across the requested source, worklet, worker, script, workflow and test scope. I combined whole-corpus static inspection with deeper line-by-line tracing of the relevant execution paths.

The additional execution included repository DSP and transport implementations, real WebCrypto with simulated IndexedDB, simulated Web Audio contexts, locally installed WASM encoders, synthetic audio and an in-memory reference-test runner.

| Verification | Result |
|---|---|
| Production revision | Confirmed `bf7b15e` |
| TypeScript | Passed |
| EN/ES dictionary parity | Passed, 1,631 messages |
| Reference-test execution | 177 passed across 12 suites |
| Published audio variants | 120 matched manifest lengths and SHA-256 values |
| Installed codec WASM binaries | Both matched published digests |
| Published corresponding-source archives | Both matched published digests |
| Tracked working-tree changes | None |

The reference tests used a small in-memory assertion adapter instead of the Vitest runner. The dictionary checker was executed in memory to avoid its temporary-file operations.

Evidence labels apply as follows.

- **CONFIRMED** means reproduced locally or established by tracing the complete relevant source path.
- **PLAUSIBLE** means a credible failure remains dependent on a browser, physical device, hosting configuration or external event I could not verify.
- **DOWNGRADED** and **REFUTED** describe changes to the first-pass assessment.

For compactness, source references below use these prefixes.

| Prefix | Directory |
|---|---|
| `C/` | `src/components/` |
| `L/` | `src/lib/` |
| `T/` | `tests/` |
| `W/` | `public/worklets/` |

All line references are to the audited revision unless explicitly identified otherwise.

---

## 2. Pass-1 re-verification

### Summary

Of the 26 original findings, **19 retain their original severity, six have a revised severity, and one is refuted**.

The principal correction is that H2 and H3 substantially overstated the security properties reasonably expected of a self-administered local experiment.

| ID | New status | Severity | Re-verification and evidence |
|---|---|---|---|
| C1 | DOWNGRADED — PLAUSIBLE | High | The deployment job lacks explicit source-repository and upstream-event checks. The production environment has no branch restrictions or reviewers, according to the supplied configuration. I could not establish which fork events GitHub will actually admit. `.github/workflows/deploy.yml:2–7,15–37`, `.github/workflows/ci.yml:2–7`. |
| H1 | DOWNGRADED — CONFIRMED | Medium | Hardware is explicitly analytics-allowlisted while displaying equipment information and accepting personal equipment parameters. Actual telemetry disclosure was not established. `L/analytics-policy.ts:6–18`, `C/hardware/HardwareRoom.tsx:33–44,80–99`, `src/content/privacy.ts:19–21,46–48`. |
| H2 | DOWNGRADED — CONFIRMED | Informational | Recovery of future assignments is reproducible by code with access to the local application and its storage. This is a client trust limitation. The ordinary playback API masks X. `L/experiments/abx-resume.ts:89–123,205–250`, `L/playback/engine.ts:420–422`. |
| H3 | DOWNGRADED — CONFIRMED | Low | Editing a stored answer changes the resumed answer. Structural and corruption validation are deficient, but trustworthy certification against the device owner is outside the design. `L/experiments/abx-resume.ts:101–114,209–223`, `L/experiments/abx.ts:123–139`. |
| H4 | CONFIRMED | High | Independently reproduced 4.68 LU after gain and 2.98 LU after rate conversion while reporting matched levels. `L/loudness/bs1770.ts:220–238`, `L/compare/pipeline.ts:71–100`, `L/playback/engine.ts:153–165`. |
| H5 | CONFIRMED | High | Absolute-correlation alignment accepts inversion. The linear crossfade nearly cancels inverted signals at its midpoint. `L/alignment/xcorr.ts:132–139,173–189`, `W/transport-core.js:125–147`. |
| H6 | CONFIRMED | High | Preparation and result metadata can refer to different selections. An unsuccessful library resume can retain old resume state while returning to configuration. `C/abx/AbxTest.tsx:158–188,268–295,322–337,486–493,577–619`. |
| H7 | CONFIRMED | High | Terminal run records retain personal fingerprints after key deletion and repeated expiry sweeps. `L/state/results.ts:185–196,202–224`, `src/content/privacy.ts:13,40`. |
| H8 | CONFIRMED | High | Overlapping same-ID synth starts left one unstopped source with an empty active-sound registry in the mock context. `L/state/audio.ts:35–49`, `L/state/synth.ts:21–24,55–74,99–112`. |
| M1 | CONFIRMED | Medium | Discarding the personal-run pointer after one answer made ordinary discovery return null. The underlying active record remained. `L/experiments/abx-resume.ts:30–44,182–187,261–274`, `L/state/results.ts:163–173,202–224`. |
| M2 | CONFIRMED | Medium | Import accepted inconsistent IDs, an invalid date, unknown fields and a completed 0/10 result with p=0. A completed import can replace an invalid result. `L/state/results.ts:62–64,243–270`, `C/ResultsView.tsx:41–55,84–89,131–138`. |
| M3 | CONFIRMED | Medium | Profile imports use separate writes and unconditional `put()`. Name and notes collisions can overwrite local information before a later failure. `C/ResultsView.tsx:41–55`, `L/state/results.ts:256–278,308–325`. |
| M4 | CONFIRMED | Medium | Equipment attribution is resolved at persistence time. The standalone download omits the equipment snapshot. `C/abx/AbxTest.tsx:322–337,486–493,635,675`, `L/state/results.ts:62–64,295–305`. |
| M5 | CONFIRMED | Medium | Simulated IndexedDB denial returned success from `saveResult()`. Perception does not await or expose failed persistence. `L/state/results.ts:67–85`, `C/perception/PerceptionRoom.tsx:44–69`. |
| M6 | CONFIRMED | Medium | Interactive desktop spectrogram readouts can use GPU display values. The separate GPU parity test does not exercise the same analysis configuration. Actual GPU error magnitude remains unmeasured. `C/spectro/SpectroView.tsx:111–122,229–257`, `L/gpu/parity.ts:14–17,109–148`. |
| M7 | CONFIRMED | Medium | A one-minute 48 kHz signal with one impulse produced 1,023 display frames entirely at −200 dB. The hop was 2,816 samples against a 2,048-sample window. `C/lab/AudioLab.tsx:50,329–348`, `L/dsp/stft.ts:9–18`. |
| M8 | CONFIRMED | Medium | First entry into inline ABX can inherit a clip loop. Later scoped-source release clears it, which narrows the original scenario. `C/ClipPlayer.tsx:28–33,72–82`, `C/abx/AbxTest.tsx:212–231`, `L/playback/engine.ts:200–206,256–285`. |
| M9 | UPGRADED — CONFIRMED | High | Standalone ABX bypasses workspace admission. A three-minute 48 kHz pair can require a 512 MiB FFT workspace alone. Browser termination was not attempted. `C/abx/AbxTest.tsx:158–181,221–231`, `L/alignment/xcorr.ts:47–52`, `L/dsp/fft-core.ts:18–20`, `L/memory/budget.ts:5–6,64–71`. |
| M10 | CONFIRMED | Medium | Global ABX shortcuts lack sufficient target and modal checks. They can intercept ordinary control keys and answer while unrelated UI is active. `C/abx/AbxTest.tsx:522–533,645–669`, `src/scripts/shell.ts:59–69`. |
| M11 | DOWNGRADED — CONFIRMED | Low | Worker responses lack the document's restrictive network policy. This is a defense-in-depth gap. No worker exfiltration path was demonstrated. `astro.config.mjs:15–34`, `public/_headers:1–11`, `src/workers/encode.worker.ts:12–18`. |
| L1 | CONFIRMED | Low | Production actions reference mutable major tags. `.github/workflows/ci.yml:16–20,38,47,63–68,87`, `.github/workflows/deploy.yml:21–28`. |
| L2 | REFUTED | — | Fourier Factory explicitly sets motion according to `prefersReducedMotion()` on mount and cleans up animation. Live preference changes are a separate coverage question. `C/fourier/FourierFactory.tsx:32,57–63,137–150`. |
| L3 | CONFIRMED | Low | Analytics tests enumerate 33 of 39 localized route definitions. Inline cleanup checks the session pointer without proving database cleanup. `T/e2e/site.spec.ts:6–12,589–609,1685–1694`, `L/i18n/routes.ts:10–61`. |
| L4 | CONFIRMED | Low | GPU outcome-dependent skips and fixed-delay UI checks can conceal regressions. `T/e2e/gpu.spec.ts:25–30,51–52,92–93`, `T/e2e/site.spec.ts:2186–2209`, `C/lab/ProvenancePanel.tsx:28–42`. |
| L5 | CONFIRMED | Low | Firefox/WebKit site runs exclude some dedicated fixtures. Some engine-specific skips have documented reasons. `playwright.config.ts:17–23`, `.github/workflows/ci.yml:53–86`, `T/e2e/site.spec.ts:2061–2063`. |
| L6 | CONFIRMED | Low | The licensing overview contradicts the actual LAME distribution and recording inventory. Installed binaries and source archives did match published hashes. `docs/LICENSING.md:8,14`, `public/sources/README.txt:4–31`, `scripts/library/approved.json:1–9`. |

### 2.1. H2 and H3 — what ABX can honestly promise

**CONFIRMED.** I created a ten-trial run using the production session implementation, real WebCrypto and simulated IndexedDB. After committing one answer, the normal resume implementation recovered the complete original assignment sequence, including all nine remaining assignments.

I also changed the stored answer from A to B. The restored session accepted B.

The distinction that matters is who controls the experiment.

| Property | Assessment |
|---|---|
| Independent random assignments | Supported |
| Hidden assignments in ordinary trial controls | Supported by the inspected source |
| No correctness feedback before completion | Supported |
| Non-exportable local encryption key | Supported |
| Secrecy against a participant inspecting their own browser | Unsupported |
| Tamper-proof experiment history | Unsupported |
| Protection against arbitrary code executing under the same origin | Unsupported |
| Guaranteed absence of playback identity cues | Unsupported |

Evidence includes `L/experiments/abx.ts:31–32,60–65,110–145`, `L/experiments/abx-resume.ts:89–123,209–223`, `C/abx/AbxTest.tsx:363–371,645–669`, `L/playback/engine.ts:420–422` and `W/transport-core.js:64–72,176–180`.

Non-exportability protects against straightforward extraction of the key material. It does not prevent the application from legitimately using that key. A resumable experiment running entirely on the participant's computer necessarily gives that computer substantial control over its execution.

H3 still warrants structural validation, authenticated consistency checks and graceful rejection of corrupted state. Adding more local encryption would provide limited protection against a determined device owner.

**Recommended English product claim**

> A self-administered, randomized blind listening comparison. LabSound hides X in the normal test interface, assigns it independently on each trial, and calculates an exact single-run binomial result. The test runs entirely on your device. Results are intended for personal learning and are not independently certified or tamper-proof.

**Recommended Spanish product claim**

> Una comparación auditiva a ciegas, aleatoria y autoadministrada. LabSound oculta la identidad de X en la interfaz normal de la prueba, la asigna de forma independiente en cada ensayo y calcula un resultado binomial exacto para una sola prueba. Todo se ejecuta en tu dispositivo. Los resultados están pensados para el aprendizaje personal y no cuentan con certificación independiente ni protección contra manipulaciones.

Update `L/i18n/en.ts:436`, `L/i18n/es.ts:437`, `src/content/guides.ts:49–52,61–64` and `src/content/science.ts:29,66`.

### 2.2. H4 — independent numerical reproduction

**CONFIRMED.** The original loudness finding survives adversarial retesting.

I used deterministic noise generated from a 32-bit linear congruential generator, seed 43, normalized to approximately ±0.1.

| Input | Reported status | Measured result |
|---|---|---|
| Two-second noise, quieter tail after 400 ms, quiet version matched to a 100× louder reference | Matched, residual 0 LU | −28.147 vs −32.828 LUFS, **4.681 LU** apart |
| 96 kHz noise and noise with an additional 36 kHz component, subsequently rendered at 48 kHz | Matched, residual 0 LU | −24.889 vs −27.873 LUFS, **2.984 LU** apart |

I did not reproduce the exact first-pass values of 4.585 and 2.751 LU. The independently constructed signals reproduce both underlying failure mechanisms.

The first case is direction-dependent because of absolute gating. Reversing my quiet-tail comparison produced effectively equal post-gain loudness. That is important for regression tests.

The central defect is explicit in `L/loudness/bs1770.ts:231–238`. The successful decision assigns `residualMismatchLu: 0`. Subsequent measurements in `L/compare/pipeline.ts:83–100` and `L/worker-client/compare.ts:157–179` do not revise eligibility.

**Fix.** Establish one authoritative final playback preparation stage. It should resample, align, apply gains, measure the final overlap, verify headroom and publish the actual measured residual.

A reasonable initial acceptance rule would be:

```ts
const delta = Math.abs(finalA.integratedLufs - finalB.integratedLufs);

const acceptable =
  Number.isFinite(delta) &&
  delta <= 0.1 &&
  Math.max(finalA.truePeakDbtp, finalB.truePeakDbtp) <= -1;

return {
  ...decision,
  residualMismatchLu: delta,
  status: acceptable ? 'matched' : 'refused',
};
```

Handle undefined integrated loudness before that calculation. The tolerance is my proposed engineering criterion and should be documented as such.

---

# 3. New findings

## Critical

No new Critical finding met the evidence threshold.

## High

### N1. Recording alignment can report 100% agreement across an actual edit

**CONFIRMED — reproduced.**

**Evidence:** `L/alignment/recording.ts:228–242,333–369`, `C/lab/AlignmentEvidence.tsx:30,45–47`, `C/lab/AudioLab.tsx:385–400,565–574,694`, `L/compare/pipeline.ts:71–84`, `L/i18n/en.ts:576,590`.

I generated eight seconds of deterministic 48 kHz mono noise. The candidate matched the reference for six seconds. Its final two seconds were delayed by 480 samples.

| Measurement | Returned value |
|---|---:|
| Actual final-section delay | 10 ms |
| Local segments agreeing with zero lag | 7 of 9 |
| Reported agreement | **100%** |
| Reported condition | **Stable** |
| Estimated lag | 0 samples |
| Reported confidence | 1 |
| Reported lag uncertainty | 0.05 samples |
| Standalone comparison eligible | Yes |

Three implementation decisions combine here.

1. The original grouping can include distinct nearby offsets.
2. The spread estimator discards both high-offset observations in this example.
3. Agreement counts membership of the primary group, even when individual segments are subsequently marked `agrees: false`.

For two observations, the current percentile indexing can select the same observation for both ends of the spread estimate.

**Failure scenario.** A user compares two recordings that differ through an edit near the end. LabSound reports stable alignment, enables residual analysis and permits ABX. The comparison may be dominated by the edit.

**Fix.** Change `alignRecording()` and its batch implementation to calculate agreement from the actual residuals against the fitted model.

```ts
const agreeing = segments.filter(s => s.agrees);
const agreement = agreeing.length / segments.length;
```

Also require adequate temporal coverage. Detect contiguous groups of disagreeing segments, including at the endpoints, and classify them separately from isolated low-confidence observations. Apply the same eligibility logic to standalone ABX.

---

### N2. Floating-point audio can defeat the advertised low starting level

**CONFIRMED — reproduced at the digital output.**

**Evidence:** `L/audio/wav.ts:95–111`, `L/audio/pcm.ts:105–110`, `C/lab/AudioLab.tsx:150–171,278,544`, `C/ClipPlayer.tsx:58–65`, `W/transport-core.js:11,143–147`, `L/i18n/en.ts:127–128`.

I constructed an in-memory, 48 kHz floating-point WAV containing a sine wave with amplitude 16.

The decoder accepted it. The actual transport implementation produced a peak of approximately **2.0143**, equivalent to **+6.08 dBFS**, despite the default −18 dB playback gain.

The floating-point decoder correctly preserves finite samples above nominal full scale. The problem is the absence of a subsequent playback-level safeguard.

**Failure scenario.** A visitor opens an unusually hot floating-point recording or processing intermediate and presses Play. The initial digital output can exceed full scale despite the application assuring them that sound always starts quietly.

I did not measure physical sound pressure or actual device clipping.

**Fix.**

- Preserve original samples for analysis.
- Calculate a playback-specific peak after conversion to the context rate.
- Refuse playback or apply clearly disclosed protective attenuation before sending samples to the worklet.
- Preserve relative gains by attenuating comparison pairs together.
- Add above-full-scale floating-point fixtures to transport and Lab tests.

`PlaybackEngine.prepareSlot()` is the appropriate final enforcement boundary. The UI should disclose protective gain where it changes an otherwise pure playback path.

---

### N3. The starting-volume preference does not control synthesized exhibits

**CONFIRMED — fully traced.**

**Evidence:** `src/layouts/Base.astro:120–122`, `src/scripts/shell.ts:67–69,80–84`, `L/state/session.ts:20–23`, `L/state/synth.ts:21–28,55–59,99–107`, `C/waves/WaveRoom.tsx:51–68`, `L/i18n/en.ts:42–43`, `L/i18n/es.ts:43–44`.

The settings interface describes a general LabSound starting playback volume.

The shared playback engine applies that setting. `playLoop()` and `playOnce()` connect their own gain nodes directly to `ctx.destination` and use exhibit-specific gains.

A visitor selecting −40 dB may subsequently start a synthesized exhibit whose nominal gain is −20 dB. For equal peak-normalized source content, that represents a 20 dB difference from the selected preference.

**Failure scenario.** Someone deliberately lowers the global starting-volume setting, changes exhibits and encounters considerably stronger synthesized output than expected.

**Fix.** Introduce a shared, centrally managed output bus for engine and synthesized playback. Preserve experiment-specific relative levels and conservative maximums. Define how the global preference interacts with calibrated educational examples and explain that behavior in both languages.

---

### N4. Stop All can restart a sequence and can authorize an unheard perception answer

**CONFIRMED — reproduced with simulated audio sources and traced through application code.**

**Evidence:** `L/state/audio.ts:42–49,58–64`, `L/state/synth.ts:99–113`, `C/games/Games.tsx:172–196`, `C/perception/PerceptionRoom.tsx:37–45,74–77`.

This is independent of H8's duplicate-registration problem.

`playOnce()` resolves its promise through `onended`, including when `stop()` caused the ending.

Audio Memory treats that resolution as normal completion, waits 120 ms and starts the next note. Its cancellation flag is set on unmount. Stop All does not set it.

The perception exercise similarly calls `setHeard(true)` after an interrupted stimulus resolves.

Audio Memory also leaves the input phase active during the 700 ms transition to the next sequence. Additional taps can schedule overlapping rounds. A wrong answer in the initial three-note round reports two remembered notes even when the participant failed on the first note.

**Failure scenario.** The visitor stops an exercise because they want silence. The next note starts without another intentional playback action. In Perception, a stopped pair can unlock an answer.

**Fix.** Give every playback sequence a cancellation signal and distinguish interrupted playback from normal completion.

```ts
type PlaybackOutcome = 'completed' | 'stopped';

const outcome = await playOnce(/* ... */);
if (outcome !== 'completed' || signal.aborted) return;
```

Register the entire sequence with the stop bus, including its silent intervals. Disable memory-game input immediately after the last correct response. Track actual completed rounds for scoring.

---

## Medium

### N5. The identical-audio null control can tell users that they distinguished identical versions

**CONFIRMED — deterministic result-path failure.**

**Evidence:** `C/abx/AbxTest.tsx:609–617,681–691`, `L/i18n/en.ts:458–459,515–518,532–533`, `L/i18n/es.ts:459–460,516–519,533–534`, `src/content/guides.ts:49–52,61–64`.

The configuration screen provides good null-test guidance. The completion screen uses the same significance verdict for all comparisons.

Consequently, a sufficiently high score in FLAC-versus-identical-FLAC can display:

> You probably could tell these versions apart.

The Spanish verdict makes the same inference.

The guide also treats a high null score as proof that something is leaking. Chance remains a possible explanation.

I independently recomputed the thresholds using `L/experiments/stats.ts:7–28`.

| Fixed trials | First score with one-sided p < 0.05 | Actual guessing probability |
|---:|---:|---:|
| 10 | 9 | 1.0742% |
| 16 | 12 | 3.8406% |
| 20 | 15 | 2.0695% |
| 25 | 18 | 2.1643% |

For ten independent 16-trial null runs, the probability of at least one ordinary significant verdict is approximately **32.40%**.

The existing null guidance correctly recommends at least 14/16 for ten planned comparisons. The resulting verdict does not enforce or display that distinction.

**Fix.** Carry an explicit null-control flag in the immutable experiment configuration. Render a separate null-test interpretation.

A significant null outcome should prompt an independent repetition and examination of possible cues. A non-significant outcome cannot certify blinding.

For ordinary comparisons, display the unadjusted single-run result and make the limitation across retries prominent. Offer an optional predeclared comparison count if the product intends to support family-wise inference.

---

### N6. Stereo channel swaps create strong switching cues despite perfect reported alignment

**CONFIRMED — reproduced.**

**Evidence:** `L/compare/pipeline.ts:40–45,71–84`, `L/alignment/xcorr.ts:98–101,173–189`, `W/transport-core.js:92–98,124–147`, `src/content/science.ts:29,66`.

I synthesized a stereo recording with channels `M + 3S` and `M − 3S`. The candidate exchanged the two channels.

The mono alignment signals were identical.

| Measurement | Result |
|---|---:|
| Alignment correlation | 1.0 |
| Channel-swap flag | False |
| Compensation | 0 dB |
| Mid-switch RMS, identity transition | 0.025890 |
| Mid-switch RMS, exchanged-channel transition | 0.008027 |
| Difference | **−10.17 dB** |

The worklet executes the same complementary crossfade for both possibilities. The difference arises from signal correlation inside that crossfade.

For the first-pass inverted-polarity case, a 240-frame ramp has a minimum amplitude factor of approximately `1/239`, or −47.57 dB relative to an identity transition.

**Failure scenario.** A participant recognizes whether X matches the previous reference from the transition itself. The result can measure a switching artifact even when steady-state discrimination is difficult.

Actual human detectability remains untested.

**Fix.** Add per-channel signed-correlation, channel-exchange and side-signal diagnostics before formal ABX. Offer an audition mode with identical fade-out, silence and fade-in behavior for every transition when correlated crossfading is unreliable.

Equal-power crossfading alone would introduce different cues for correlated material. It is not a sufficient remedy.

---

### N7. Declared surround layouts lose their channel mapping before loudness analysis

**CONFIRMED — reproduced numerically.**

**Evidence:** `L/audio/wav.ts:81–91,108–111`, `L/loudness/bs1770.ts:96–99,152,174,192–193`, `C/lab/AudioLab.tsx:150–155,615–621`, `L/alignment/recording.ts:55–57`, `L/compare/pipeline.ts:40–44,59,83–84`.

The extensible WAV parser validates the channel mask's population but does not propagate the speaker mapping into the loudness calculation.

The loudness implementation supports explicit weights. The normal call path falls back to equal weighting.

Using six conventional 5.1 channels, I changed only the fourth channel, LFE.

| Measurement | Reference | Candidate |
|---|---:|---:|
| Explicit LFE exclusion and surround weights | −18.6214 LUFS | −18.6214 LUFS |
| Default candidate gain decision | — | **−1.7609 dB** |

The Lab recording matcher independently refuses layouts above stereo. Standalone comparison has a different path, and playback beyond stereo requires a suitably capable output.

**Failure scenario.** A surround file receives a loudness or level-compensation difference caused solely by low-frequency-effects content that should have been excluded under its declared layout.

**Fix.** Preserve speaker identities through `parseWav()`, `SourceDescriptor`, worker messages and `measureLoudness()`. Supply the appropriate per-layout weights. Refuse standardized loudness and formal comparison where the mapping cannot be established, or explicitly identify an uncalibrated estimate.

---

### N8. Resuming the same files can use a materially different comparison procedure

**CONFIRMED — reproduced for alignment.**

**Evidence:** `C/lab/AudioLab.tsx:197–201,385–400,565–574`, `C/abx/AbxTest.tsx:138–151,158–184,268–295,322–337`, `L/dsd/file.ts:13–15,37–68`, `L/audio/decode.ts:140–154,166–169`.

Inline ABX can use the Lab's long-recording alignment result. Standalone preparation uses direct comparison unless the original inline pair and callback are still present.

I tested four seconds of 48 kHz mono noise against the same recording with a one-second lead-in.

- Lab recording alignment found a stable 48,000-sample offset.
- The prealigned worker comparison was eligible.
- Direct standalone comparison was ineligible.

The same disparity affects DSD. The Lab has a dedicated DSD conversion route. The ordinary ABX picker does not reproduce it.

Resume verifies personal file hashes, digital volume and maximum output channels. It does not establish equivalence of the entire preparation procedure or the actual playback context rate.

**Failure scenario.** A user starts an inline comparison, navigates away and attempts to continue with the same files. The run can become impossible to restore, or a newly prepared comparison can differ from the original conditions.

**Fix.** Store a versioned preparation record containing decoder route, input hashes, chosen overlap, alignment method, rate, gain, channel mapping and final preparation identity. Use one preparation implementation across Lab, standalone and resume. Reject a changed preparation with an explicit invalid-run reason.

---

### N9. FLAC files without a stored MD5 receive a positive integrity verdict

**CONFIRMED — reproduced with the actual encoder and decoder.**

**Evidence:** `L/audio/flac.ts:264–265,324–347,359–360`, `L/audio/pcm.ts:46–54`, `C/lab/AudioLab.tsx:647`, `L/i18n/en.ts:623–624`, `L/i18n/es.ts:624–625`.

I encoded a FLAC, cleared the 16-byte STREAMINFO MD5 field and decoded it.

The decoder correctly skipped MD5 verification when the field was all zero. Its generic successful native-audio descriptor still contained `valid: true`.

The Lab interprets that field as evidence that the MD5 matched.

**Failure scenario.** A visitor uses the Lab to check file integrity and receives an affirmative checksum result for a file that contains no stored checksum.

**Fix.** Distinguish successful decoding from checksum verification.

```ts
type ChecksumStatus = 'verified' | 'absent' | 'failed';
```

Propagate that status from `decodeFlac()` through the descriptor and render it independently. Test matching, mistmatching and absent checksums.

The existing `T/unit/audio-media.test.ts:137–139` coverage does not establish correct handling of this missing-checksum presentation.

---

### N10. FLAC export silently quantizes and clips source samples

**CONFIRMED — reproduced.**

**Evidence:** `C/lab/EncodePanel.tsx:19–28,87–99,130–134`, `L/encode/flac.ts:200–210,225–233,252–260`, `L/i18n/en.ts:677`, `L/i18n/es.ts:678`.

The visible FLAC preset exports 16-bit audio. Its encoder rounds to integer codes, clamps out-of-range values and records the clipping count. It explicitly reports `dither: 'none'`.

My synthetic test produced the following results.

- Two samples at +1.2 became 32767.
- A sample at 0.4 of a 16-bit step became zero.
- The encoder reported two clipped samples.
- The Lab's displayed export information discarded those settings.

The FLAC codec preserves the newly quantized codes losslessly. A 24-bit or floating-point input can nevertheless undergo irreversible changes before encoding.

**Failure scenario.** A visitor exports a processed or high-resolution source expecting a lossless version and unknowingly introduces truncation or clipping.

**Fix.** Expose source and output precision, clipping count, quantization method and dither status. Warn before clipping. Offer 24-bit export where supported and optional documented TPDF dither for precision reduction. Preserve integer-exact paths without adding unnecessary dither.

---

### N11. Playback preparation can fail before the first user gesture and leave enabled controls without loaded audio

**CONFIRMED — simulated activation failure. Browser incidence PLAUSIBLE.**

**Evidence:** `C/hardware/DigitalVolume.tsx:48–76,109–110`, `C/loudness/LoudnessWar.tsx:88–127,168`, `C/mastering/MasteringStudio.tsx:99–125,155–159,222–223`, `L/state/session.ts:15–33`, `L/state/audio.ts:20–30`, `L/playback/engine.ts:66–70,288–292`.

Several effects perform DSP processing and immediately attempt to obtain the shared playback engine. They run as a consequence of loading or recalculating content.

The engine has an explicit activation check.

In an activation-aware mock with an otherwise running context, a pre-activation engine request failed with `E_NO_AUDIO_CONTEXT`. Obtaining an engine after activation succeeded, but selecting the expected unloaded slot then failed with `E_DECODE_FAILED`.

The affected effects can catch the original failure, clear their busy state and leave subsequent playback controls available.

**Failure scenario.** The visitor opens Mastering, waits for processing and presses Play as their first interaction. The handler assumes successful slot preparation.

**Fix.** Separate offline DSP preparation from playback initialization. Obtain or resume the context inside the gesture handler. Add an idempotent `ensureLoaded(preparedVersion)` that retries loading and verifies the slot before switching.

Add browser cases that visit each exhibit and use Play as the first gesture. The existing initial-activation and mastering tests do not cover that exact sequence. `T/e2e/site.spec.ts:103–113,850–862`.

---

### N12. Museum source changes can present stale audio and measurements

**CONFIRMED — source trace. Timing incidence PLAUSIBLE.**

**Evidence:** `C/mastering/MasteringStudio.tsx:68–97,114–125,174`, `C/hardware/DigitalVolume.tsx:49–72,92`, `C/loudness/LoudnessRoom.tsx:54–60,75–84,145`, `C/lossy/LossyCompare.tsx:76–118,138–156,169–184`, `L/mastering/render.worker.ts:10–25`.

Several source-loading promises can complete after the selected recording changes. A generation check in a subsequent DSP job does not necessarily invalidate the preceding source fetch.

The mastering worker also lacks comprehensive worker startup, runtime and message-deserialization error handling. Its current job ID check discards stale replies after the work has already consumed processing and memory.

Lossy Compare can clear the displayed comparison while previously loaded audio continues. Its play/pause decision also consults state that can belong to that previous comparison.

**Failure scenario.** The user selects recording A and quickly selects B. A completes last, restoring the wrong audio under B's current control state.

**Fix.**

- Assign a generation at the beginning of every recording change.
- Abort the previous fetch and reject every stale completion.
- Associate results, engine slots and displayed controls with the same immutable generation.
- Stop or release previous playback immediately on source changes.
- Add `onerror`, `onmessageerror` and cancellation handling to MasteringStudio.
- Coalesce rapid mastering updates and transfer only owned worker buffers.

---

### N13. Clearing the Lab does not consistently release derived state or reset filename visibility

**CONFIRMED — fully traced.**

**Evidence:** `C/lab/AudioLab.tsx:85–104,206–235,286–289,315,343,350,418,508,550–574`, `C/lab/EncodePanel.tsx:47–61,93–99,130–131`, `L/state/lab-workspace.ts:40–48`.

`clear()` aborts registered file jobs, empties the workspace and clears the selected interval. Several derived data objects remain in component state, including prior analysis and display results. They can remain hidden until overwritten or unmounted.

The show-filenames preference also survives workspace clearing. It controls whether a subsequent analysis export includes a personal filename.

An additional case occurs when removing an encoded version while retaining its parent source. The encoder's previous download Blob can remain available because the encoder remains mounted under the same source key.

Inline ABX also creates an `AbortController` whose controller is immediately discarded.

**Failure scenario.** A shared-device user clears one workspace and starts another. The earlier filename-display decision applies to the new export. Removing a generated version may leave its download available.

The full-workspace clear does unmount the encoder, and regular scoped playback cleanup exists. I found no evidence that this particular defect writes raw audio persistently.

**Fix.** Centralize source removal and workspace reset. Clear every keyed analysis result, reset `showNames`, cancel inline comparison jobs, invalidate pending generations and revoke download URLs associated with removed versions.

Add an explicit assertion that a newly cleared workspace begins with hidden names.

---

### N14. Equipment selection can remain stale across tabs, including after deletion

**CONFIRMED — reproduced with shared storage simulation.**

**Evidence:** `L/state/results.ts:295–306,327–330`, `C/hardware/HardwareRoom.tsx:35–44`, `C/abx/AbxTest.tsx:635`.

`activeProfileSnapshot()` returns the module-level cache whenever it is non-null. It reads current persistent state only when that cache is empty.

I selected profile A, changed the underlying active-profile storage to B and obtained A from the getter.

The application sends a same-window custom event for profile changes. That does not synchronize independent module caches across browser tabs.

**Failure scenario.** The visitor removes or changes an equipment profile in My Results while an ABX or hardware tab remains open. The other tab can continue using the stale profile and add its name to subsequent results.

**Fix.** Synchronize active-profile changes through the browser storage event or a dedicated broadcast channel. Invalidate the cache on profile deletion. Snapshot the selected profile at Begin and use that immutable snapshot throughout the experiment.

Historical profile snapshots require an explicit deletion policy because deleting a profile and anonymizing past results are separate operations.

---

### N15. Storage and file exceptions can trigger a second failure in the translation layer

**CONFIRMED — reproduced at the error-rendering boundary.**

**Evidence:** `L/state/results.ts:112–122`, `L/experiments/abx-resume.ts:89–98,118–130`, `C/abx/AbxTest.tsx:158–165,354,568,618,637`, `L/i18n/index.ts:15–23,42–44`.

Native browser exceptions can contain numeric `.code` values. Several handlers pass `e?.code` directly into the translated error namespace.

A `QuotaExceededError` DOMException produced numeric code 22. Resolving `errors.22` through the actual translation implementation threw a missing-key exception.

The dictionary lookup has unconditional throwing behavior despite its comment describing development behavior.

**Failure scenario.** A browser denies storage or a transaction fails at quota. A recoverable storage problem causes UI rendering to fail while attempting to explain it.

**Fix.** Create one exception normalization function. Preserve known LabSound error codes and map native exception names to stable localized categories.

Use a guaranteed generic error key for unknown values. Test quota exhaustion, inaccessible files, denied IndexedDB, worker failure and unexpected exceptions in both languages.

---

### N16. Short loop changes can retain the previous loop, and end-of-file switching creates misleading underruns

**CONFIRMED — reproduced in the transport core.**

**Evidence:** `C/ClipPlayer.tsx:72–82`, `C/lab/WaveformOverview.tsx:104–108`, `W/transport-core.js:112–117,139–155,172–181`, `C/abx/AbxTest.tsx:235–257`, `L/state/session.ts:24–28`.

There are three separate issues.

1. A selected interval shorter than or equal to 50 ms can leave a previous longer loop installed because the effect has no clearing branch.
2. Wrapping is a direct jump between the end and start samples. It does not protect against a discontinuity.
3. An active switch near the end of two equal-length sources can continue into missing frames and report an underrun.

With a synthetic endpoint discontinuity, I measured a step of approximately 0.2518 at the default playback level. A switch close to the end of a 96,000-frame pair emitted an underrun after the position advanced to frame 96,226.

ABX explicitly invalidates several device and playback failures, but does not apply an equivalent policy to `late` and `underrun` events.

**Failure scenario.** A visitor believes they are monitoring a newly selected excerpt while an old loop continues. A formal run can also complete after a transport disruption that should be disclosed.

**Fix.** Clear invalid loop ranges explicitly. Define separate exact-loop and click-reduced playback modes. Terminate or shorten crossfades consistently at a shared end boundary. Distinguish expected EOF behavior from actual skipped render frames and record genuine disruptions in the experiment.

---

### N17. Desktop spectrogram keyboard users cannot move the time probe

**CONFIRMED — fully traced.**

**Evidence:** `C/lab/AudioLab.tsx:361–367,557–561`, `C/spectro/SpectroView.tsx:119–122,287–307,321–332,360–362`, `C/lab/viewport-input.ts:50–63`.

The desktop interactive viewport reserves horizontal arrow keys for panning. `SpectroView` explicitly returns before changing the time coordinate in that mode.

The viewport handler changes the view transform, not the probe.

The initial readout is placed at 35% of the recording duration. Enter can seek to that probe, but keyboard-only users cannot move its time coordinate using the same available controls as pointer users.

**Failure scenario.** A visitor using a keyboard can inspect different frequencies but cannot select arbitrary time-frequency measurements or seek to a chosen measurement position through the desktop spectrogram.

**Fix.** Define separate documented keyboard gestures for moving the probe and panning. A practical mapping would reserve unmodified arrows for the probe and a modifier for viewport movement. Expose the current time and frequency in an accessible readout and announce deliberate keyboard changes without flooding the live region during pointer movements.

---

### N18. The deployment workflow can publish an untested dispatch or superseded build

**CONFIRMED — workflow behavior. Actual unintended deployment PLAUSIBLE.**

**Evidence:** `.github/workflows/deploy.yml:7–19,21–37`, `.github/workflows/ci.yml:29–32,47–51`, `astro.config.mjs:6–7`, `scripts/audit-assets.mjs:45–46`.

This extends C1 with two independently established release-integrity issues.

- `workflow_dispatch` satisfies the deployment condition without a successful CI run for the selected revision.
- An automatically selected successful SHA is not checked against the current trusted production tip before deployment.

CI publishes a build artifact. Deployment checks out source, installs dependencies and builds again, with an additional deployment configuration variable.

The tested build and the published build therefore lack an enforced identity relationship. Generated audit timestamps also prevent naïve byte-for-byte reproducibility.

**Failure scenario.** A maintainer manually requests deployment of a revision that has not completed the release checks. An older successful revision can also become the deployed revision if scheduling and completion order diverge.

The supplied absence of production branch restrictions and reviewers increases the importance of the workflow's own checks. First-time contributor CI approval only addresses permission to run CI.

**Fix.**

1. Restrict production publication to verified trusted-source runs.
2. Verify repository identity, event type, production branch and intended revision.
3. Use a separate explicit rollback operation for intentional older revisions.
4. Promote an immutable, verified artifact produced by trusted CI.
5. Keep deployment credentials within a minimal publication job.
6. Pin action implementations and disable unnecessary persisted checkout credentials.

I could not verify GitHub's live event payloads or environment enforcement offline. I would not characterize C1 as a demonstrated production takeover.

---

## Low

### N19. A newly written backup can exceed the application's own import limits

**CONFIRMED — fully traced.**

**Evidence:** `L/state/results.ts:243–253,281–292,318–325`, `C/ResultsView.tsx:41–55`.

`saveProfile()` permits additional profiles without an equivalent 100-profile global limit. Export includes all stored profiles. Import rejects an array longer than 100.

The corresponding result import limit is 10,000 entries.

**Failure scenario.** A long-term user exports a complete backup which that same application version subsequently refuses to import.

**Fix.** Make export and import limits compatible. Support bounded streaming or documented multipart backups for large histories. Test export-to-import round trips at and immediately above each boundary.

---

### N20. The microscope gives an incorrect impression at exactly Nyquist

**CONFIRMED — deterministic mathematical boundary case.**

**Evidence:** `C/microscope/Microscope.tsx:31–42,83–87,106–113`, `L/i18n/en.ts:1293–1296`, `L/i18n/es.ts:1294–1297`.

At an 8 kHz sampling rate, a zero-phase 4 kHz sine is sampled at its zero crossings. Its ideal samples are all zero. The 16-bit quantized sequence is zero as well.

The frequency-folding presentation still identifies a 4 kHz apparent frequency. Its warning applies above Nyquist and misses this equality case.

The result depends on phase. At exactly Nyquist, the samples cannot represent arbitrary sinusoidal phase and amplitude.

**Fix.** Add a dedicated Nyquist-equality explanation and a phase control or paired sine/cosine example. Describe the sampling condition with an appropriate strictly band-limited boundary.

---

### N21. Dither and true-peak explanatory text overstates or misidentifies the implemented methods

**CONFIRMED — source and mathematical trace.**

**Evidence:** `L/i18n/en.ts:1129,1296,1487`, `L/i18n/es.ts:1130,1297,1488`, `L/loudness/bs1770.ts:9–11,105,134–136`, `L/dsp/quantize.ts`.

The microphone-independent educational statement that dither turns quantization error into fully signal-independent noise is too broad.

For non-subtractive TPDF dither, the familiar desirable error-moment properties do not imply that the entire error distribution is independent of the input.

The Loudness War and Mastering explanations also describe the meter as 4× true peak. The actual loudness implementation selects 8× below 96 kHz and 4× at higher rates.

**Fix.** Explain that suitable dither suppresses correlated quantization distortion and stabilizes the relevant error statistics under the stated conditions. Generate the true-peak method label from the actual analysis configuration.

The Spanish versions reproduce the same substantive problems.

---

### N22. The mobile menu has a likely focus-order problem

**PLAUSIBLE — source trace, no browser or assistive-technology reproduction.**

**Evidence:** `src/layouts/Base.astro:77–85,100–104,127`, `src/scripts/shell.ts:31–41`, `src/styles/shell.css:37–49`.

The navigation appears earlier in DOM order than its mobile trigger. Opening the overlay does not establish an explicit forward focus transition into that navigation. Escape handling restores focus, but ordinary Tab movement may continue into the page behind the visible menu.

**Failure scenario.** A keyboard-only mobile or narrow-window visitor opens the menu, presses Tab and lands outside the visible navigation.

**Fix.** Move focus to the first navigation control on open, restore focus on close and prevent interactive background content from receiving focus while an overlay is functioning as a modal navigation surface. Verify the behavior with keyboard-only and screen-reader browser tests.

---

### N23. Several tests provide evidence without enforcing the behavior their names imply

**CONFIRMED — test-source review.**

| Test | Weakness |
|---|---|
| `T/unit/abx-gate.test.ts:10–21` | Verifies play counters. It does not establish that the worklet rendered 500 ms of X. |
| `T/e2e/site.spec.ts:136–155` | Initial trial markup and the ability to proceed after clicking X provide limited evidence about assignment-dependent changes after switching. |
| `T/e2e/gpu-diagnostic.spec.ts:64–68` | Requiring underruns to be nonnegative permits any number of underruns. |
| `T/e2e/xbrowser.spec.ts:16–34` | Some browser decoder timing outcomes are collected as attachments without equivalent strict acceptance criteria for every codec. |
| `T/e2e/encode.spec.ts:131–137` | App-reported capability can prevent round-trip testing of native encoders. A capability regression can therefore remove coverage. |
| `T/e2e/a11y.spec.ts:4–17` | Automated checks primarily inspect initial page states after fixed delays. Important opened, busy, failed and completed states remain outside that check. |
| `T/e2e/site.spec.ts:35–68` | The privacy request assertions do not establish that every conceivable same-origin request contains no private data. |

**Fix.** Add independent capability checks, require explicit expected outcomes, inspect rendered sample counters and assert meaningful upper bounds. Record skipped test counts by engine and capability in CI.

For privacy, use a recognizable synthetic filename and metadata marker and assert against URL paths, queries, headers and request bodies across the entire operation.

---

## 4. Deeper subsystem assessment

### 4.1. AudioWorklet, switching and ABX protocol

| Property | Finding |
|---|---|
| Common sample clock | **CONFIRMED sound.** All loaded versions are read at one source position and advance together. `W/transport-core.js:100–151`. |
| Command timing | **CONFIRMED limitation.** Commands take effect at a render boundary. The ramp itself is sample-stepped. There is no sample-indexed future command scheduler. `W/transport-core.js:1–5,25–77,124–158`. |
| Correlated crossfade | **CONFIRMED sound within its assumptions.** Complementary gain coefficients preserve identical aligned signals without a +3 dB midpoint boost. `W/transport-core.js:125–137`. |
| Rapid switching | **CONFIRMED behavior.** One pending switch is retained during an active fade. Later requests replace the pending destination. `W/transport-core.js:64–72,152–158`. |
| Denormals and nonfinite output | **CONFIRMED sound.** The renderer flushes subnormal and nonfinite final values. `W/transport-core.js:143–147`. |
| Rate consistency | **CONFIRMED partial protection.** Slot loading converts to the common context rate. The level decision occurs earlier, producing H4. `L/playback/engine.ts:153–166`. |
| Stale worklet reports | **CONFIRMED sound for normal state reports.** Revisions filter obsolete state updates. `L/playback/engine.ts:365–387,412–421`. |
| Blind slot masking | **CONFIRMED sound at the public snapshot boundary.** Raw transport slots are converted to public X. `L/playback/engine.ts:420–422`. |
| X listening gate | **CONFIRMED limitation.** Positive position deltas between successive X reports accumulate toward 500 ms. There is no equivalent mandatory A/B listening requirement. `C/abx/AbxTest.tsx:37,63–68,245–257,375–390`. |
| Trial independence | **CONFIRMED sound.** Independent cryptographic draws implement the stated Bernoulli null. `L/experiments/abx.ts:31–32,60–65`. |
| Early stopping | **CONFIRMED sound for one completed run.** Aborted or invalid sessions do not receive a completed p-value. Repeated attempts remain susceptible to selection bias. `L/experiments/abx.ts:93–133`, `C/abx/AbxTest.tsx:502–512,689–705`. |
| Invalid-run handling | **CONFIRMED partial protection.** Volume, route and interruption checks exist. Late and underrun events lack equivalent treatment. `C/abx/AbxTest.tsx:235–257,378–390,495–520`. |

I found no independently reproducible assignment-dependent CPU delay, buffer-position difference or message-latency cue for identical material. I did establish the signal-dependent transition cues in H5 and N6.

A convincing browser validation should compare rendered samples and observable timing distributions across XA and XB, including rapid switching, near-EOF switching, mono output and different context rates.

### 4.2. DSP and scientific measurements

#### Resampling

**CONFIRMED.** Independent sinusoidal measurements of the production 96 kHz to 44.1 kHz resampler produced the following approximate gains after discarding boundary samples.

| Input frequency | Measured relative level |
|---:|---:|
| 1 kHz | +0.00030 dB |
| 20 kHz | −0.00018 dB |
| 21 kHz | −7.53 dB |
| 23 kHz | −123.12 dB |
| 30 kHz | −134.76 dB |

Evidence includes `L/dsp/resample.ts:61–79,95–118` and `T/reference/resample.test.ts:7–31`.

These results support strong rejection for the tested stopband frequencies. The attenuation at 21 kHz is part of the transition region. I would disclose the effective passband in any educational example that depends on content close to the output Nyquist frequency.

I did not establish a general aliasing defect for the tested conversion.

#### Loudness and edge inputs

**CONFIRMED.** Additional tests established these results.

| Input | Actual behavior |
|---|---|
| Equal silent files | Alignment uncertain, loudness matching refused |
| Equal constant-DC files | Alignment uncertain, no formal comparison eligibility |
| Noise with added constant DC | Alignment remained correctly correlated |
| Equal 19,199-frame signals at 48 kHz | Integrated loudness unavailable, matching refused |
| Equal 19,200-frame signals at 48 kHz | Integrated loudness available, matching accepted |

Evidence includes `L/alignment/xcorr.ts:39–52,83–106,143–189` and `L/loudness/bs1770.ts:45–60,117–120,158–177,203–217`.

The 400 ms boundary is handled consistently. A DC step can produce finite K-weighted energy through the filter transient, so a DC-only file should not be interpreted as a useful listening comparison merely because the meter returns a value.

#### Spectral analysis

**CONFIRMED.** The reference suites support the FFT, ordinary windowing, one-sided spectrum and STFT calculations. The primary display problem arises from the long-file hop policy in M7.

For long recordings, use a bounded representation that examines every interval. A practical approach is to compute overlapping windows and aggregate them into display columns using power means and an optional maximum channel for transient preservation.

`L/dsp/stft.ts:9–18`, `C/lab/AudioLab.tsx:329–348`, `L/worker-client/operations.ts:19–37`.

#### DSD

**CONFIRMED.** The native DSD path has meaningful validation and limits.

- DSF and DFF parsing bounds-check chunk sizes, channel counts and sample counts.
- Unsupported compressed DFF content is refused.
- Lab conversion is limited to mono/stereo and 180 seconds.
- The conversion rate is 88.2 kHz.
- The decimator applies a documented headroom convention and rejects excessive output.

Evidence includes `L/dsd/parse.ts:32–56,102–133,156–181,186–219`, `L/dsd/file.ts:13–15,37–68`, `L/dsd/decimate.ts:103–112,130–141`.

I found no confirmed DSD bit-order or decimation defect in this pass. DSD resume interoperability remains covered by N8.

### 4.3. Decoding, encoding and metadata

**CONFIRMED.** The production code contains substantial input validation.

| Format or boundary | Checked behavior |
|---|---|
| ID3 and MP3 | ID3 length handling, MPEG header checks, bitrate and frame bounds. `L/audio/sniff.ts:4–11`, `L/audio/probe.ts:35–62`. |
| Ogg, Vorbis and Opus | Packet and granule validation, bounded header inspection, codec-specific duration checks. `L/audio/probe.ts:97–161,198–240`. |
| WAV/RF64 | Chunk boundaries, format validation and extensible-layout checks. `L/audio/wav.ts:39–111`. |
| FLAC | STREAMINFO validation, metadata bounds, per-frame allocation checks and optional MD5 validation. `L/audio/flac.ts:242–295,324–360`. |
| MP4 | Bounded structural parsing and sample-table validation. `L/audio/probe-mp4.ts:136–153,228–247`. |
| PCM allocation | Integer size checks and allocation failure normalization. `L/audio/pcm.ts:4–29`. |

I did not reproduce an infinite metadata parsing loop or a crash specifically caused by an ordinary ID3 or Vorbis comment tag.

The standalone memory exposure in M9 is still material because these structural guards and the Lab's device-specific admission policy serve different purposes.

**Encoder verification.** I exercised the installed WASM encoder implementations on two seconds of 48 kHz stereo PCM and probed their outputs.

| Preset | Assessment |
|---|---|
| MP3 128 CBR | **CONFIRMED** configured and encoded |
| MP3 320 CBR | **CONFIRMED** configured and encoded |
| MP3 V2 | **CONFIRMED** passed VBR quality 2 and encoded |
| Vorbis q3 | **CONFIRMED** passed quality 3 and encoded |
| Opus 64/128 | **CONFIRMED** requested VBR targets. Actual browser output unverified |
| AAC 128 | **CONFIRMED** requested CBR target. Actual browser output unverified |
| FLAC 16-bit | **CONFIRMED** encoded and decoded, with the limitations in N9 and N10 |

Evidence includes `C/lab/EncodePanel.tsx:19–28`, `L/encode/wasm.ts:11–57`, `L/encode/webcodecs.ts:8–21,47–57,92–126`.

A requested bitrate is not evidence of exact effective file bitrate. Native AAC and Opus implementations remain browser-dependent. The UI already acknowledges that provider difference in `L/i18n/en.ts:677` and `L/i18n/es.ts:678`.

### 4.4. Worker boundaries

**CONFIRMED — source review.**

| Worker | Ownership, cancellation and remaining limitation |
|---|---|
| Analysis | Versioned request IDs, owned transferable buffers, serialized work, progress filtering and cancellation. Most payload/result shape guarantees remain TypeScript-level. `L/worker-client/index.ts:31–95,148–168,212–239,277–346`, `src/workers/analysis.worker.ts:8–39`. |
| Encoding | Dedicated worker, incremental transferred chunks, abort termination and worker error handling. Capability probe has a timeout. `L/encode/index.ts:27–45,54–110`, `src/workers/encode.worker.ts:31–71`. |
| GPU | Serialized request handling and termination on cancellation or worker failure. Requests use structured cloning, which adds memory pressure. `L/gpu/worker.ts:33–94,119–120`, `src/workers/gpu.worker.ts:8–40`. |
| DSD conversion | Owned input copy transferred to a dedicated worker, abort termination and handling for worker and message errors. `L/dsd/file.ts:44–58`, `L/dsd/convert.worker.ts:10–34`. |
| DSD noise landscape | Dedicated calculation, progress replies, transferred result arrays and explicit failure reply. `L/dsd/noiseLandscape.worker.ts:3–14`, `C/dsd/NoiseLandscape.tsx:32–64`. |
| Mastering | Job IDs and caught rendering failures, with inadequate cancellation and worker-level failure handling described in N12. `L/mastering/render.worker.ts:10–25`, `C/mastering/MasteringStudio.tsx:68–97`. |
| AudioWorklet | Owned PCM transfers and revision acknowledgments. Internal commands assume a trusted producer. `L/playback/engine.ts:177–196,365–396`, `W/transport-core.js:25–77`. |

The worker channels I identified are dedicated internal communication paths. I found no corresponding untrusted cross-window `message` listener that would independently require an origin allowlist.

A worthwhile hardening step is to validate reply discriminants, expected buffer lengths, sample rates and result dimensions at each worker boundary. Unknown or mismatched replies should terminate or fail the current job cleanly.

---

## 5. Storage and privacy inventory

### 5.1. Browser storage keys

**CONFIRMED — source inventory.**

#### Persistent localStorage

| Key | Contents | Evidence |
|---|---|---|
| `labsound.theme` | Selected theme | `src/scripts/shell.ts:22,73`, `src/layouts/Base.astro:67` |
| `labsound.locale` | Preferred language | `src/pages/index.astro:44–48`, `src/scripts/shell.ts:56` |
| `labsound.depth` | Detail level | `L/state/depth.ts:10–16`, `src/scripts/shell.ts:65,77` |
| `labsound.volumeDb` | Starting playback gain | `src/scripts/shell.ts:67–84`, `L/state/session.ts:20–23` |
| `labsound.lab.panes` | Lab panel widths | `C/lab/workspace.ts:7–37` |
| `labsound.gpu-display` | CPU/automatic display preference | `L/gpu/preference.ts:5–18` |
| `labsound.profile.active` | Active profile ID, name and equipment kind | `L/state/results.ts:295–306` |

These survive application restarts unless explicitly removed or site data is cleared. Active-profile selection has the cross-tab defect described in N14.

#### Tab sessionStorage

| Key | Contents | Evidence |
|---|---|---|
| `labsound.journey` | Active museum journey | `L/atlas.ts:74`, `C/atlas/JourneyBar.tsx:14–21` |
| `labsound.gpu-adapter-failure` | GPU failure reason | `L/gpu/preference.ts:6,45–53` |
| `labsound.dsd.noiseLandscape.v1` | Calculated demonstration spectra | `C/dsd/NoiseLandscape.tsx:14,32–64` |
| `labsound.state.fourier.mix` | Harmonic mixer state | `C/fourier/FourierFactory.tsx:31` |
| `labsound.state.fourier.dft` | DFT frequency, size and window | `C/fourier/DftLab.tsx:18` |
| `labsound.state.frequency` | Library selection and analysis settings | `C/spectro/FrequencyUniverse.tsx:17` |
| `labsound.state.waves` | Wave controls | `C/waves/WaveRoom.tsx:18` |
| `labsound.state.lossy` | Codec comparison and residual gain | `C/lossy/LossyCompare.tsx:42` |
| `labsound.state.hardware.calc` | Equipment sensitivity, impedance and target calculator state | `C/hardware/HardwareRoom.tsx:33,95–99` |
| `labsound.state.lab.preset` | Library handoff selection | `L/state/journey.ts:8–22` |
| `labsound.state.lossy.preset` | Library handoff selection | `L/state/journey.ts:8–22` |
| `labsound.state.abx.preset` | Selected ABX library material | `C/abx/AbxTest.tsx:143–144`, `C/lossy/LossyCompare.tsx:163` |
| `labsound.abx.resume` | Resume pointer containing a run ID | `L/experiments/abx-resume.ts:7,171–187` |
| `labsound.abx.answered:<id>` | Tab protection marker for an answered run | `L/experiments/abx-resume.ts:8,30–44` |

The generic state persistence mechanism is implemented in `L/state/depth.ts:35–45`. Preference failures are generally caught and degrade to in-memory/default state.

#### IndexedDB

| Database / store | Contents | Retention |
|---|---|---|
| `labsound` v3 / `results` | Completed and invalid listening results, experiment configuration, trial details and possible equipment snapshot | Until deletion |
| `labsound` v3 / `profiles` | Equipment name, type, notes and creation time | Independent profile deletion |
| `labsound` v3 / `abxRuns` | Run state, metadata, file hashes, stored answers and sealed assignment material | Active expiry with exceptions. Terminal records persist under H7 |
| `labsound-abx-resume` / `keys` | Non-exportable encryption keys and key metadata | Best-effort terminal removal and orphan collection |

Evidence includes `L/state/results.ts:7–13,49–64,125–225,318–333` and `L/experiments/abx-resume.ts:12–15,89–149`.

### 5.2. What Delete All actually removes

**CONFIRMED — simulated IndexedDB.**

The primary results deletion operation clears both results and ABX runs transactionally. After clearing, querying the previous run returned no record and a subsequent stale answer returned `ended`.

`L/state/results.ts:93–109,179–198`, `C/ResultsView.tsx:64–69`.

| Data | Removed by Delete All results? |
|---|---|
| Stored listening history | Yes |
| Active ABX database records | Yes |
| Completed and invalid ABX database records | Yes |
| Resume encryption keys | Separate best-effort cleanup |
| Equipment profiles and notes | No |
| Active-profile preference | No, unless separately cleared |
| Other application preferences | No |
| Session state in other tabs | No immediate guaranteed removal |
| Downloads previously saved by the user | Outside application control |

This separation can be reasonable if the action is consistently described as deleting results. A separate comprehensible **Delete all LabSound data** operation would improve privacy control.

### 5.3. Fingerprint retention is an actual policy contradiction

**CONFIRMED.** Both language versions say the in-progress test is held in session storage and removed when the test finishes or another starts.

`src/content/privacy.ts:13,40`.

The actual implementation stores the substantive run in IndexedDB. Session storage contains the pointer and protection markers.

I committed a personal-file run, transitioned it to invalid, deleted its encryption key and ran two future expiry sweeps. Its personal file hashes remained present.

This is the strongest privacy finding because it directly contradicts an explicit assurance without requiring any third-party behavior.

**Recommended repair.**

- Remove sensitive run metadata transactionally upon completion or invalidation.
- Retain a minimal terminal tombstone only where necessary for concurrency protection.
- Delete legacy terminal fingerprints through an additive migration or startup scrub.
- Implement distinct Pause and Discard actions.
- Specify a comprehensible expiry policy and enforce it independently of indefinitely surviving tab markers.
- Correct both privacy pages when the implementation changes.

---

## 6. Security, network and production exposure

### 6.1. Personal-data network paths

**CONFIRMED — source review, bounded conclusion.**

Personal-file handling uses browser data buffers, local audio decoding, local workers and Blob downloads. The identified network requests load built-in library material or application assets.

Evidence includes `C/lab/AudioLab.tsx:183–225,412–435`, `L/state/library.ts:51–74`, `L/state/depth.ts:53–59` and `C/lab/EncodePanel.tsx:87–99`.

I found no application path that intentionally sends personal recording bytes, equipment notes, ABX answers or analysis results to an upload endpoint.

The filename inclusion path in N13 concerns a local export. I did not identify corresponding filename insertion into document titles, navigation URLs or clipboard writes.

This assessment excludes injected third-party code, browser extensions and live hosting behavior.

### 6.2. HTML insertion and URL construction

**CONFIRMED — source review.**

The relevant raw HTML insertion points are application-created structured data, authored equations, generated SVG and checked-in content.

- `C/ExhibitShell.astro:36`
- `C/MethodCard.astro:16`
- `C/RoomArt.astro:94`
- `src/views/Guide.astro:24`
- `src/views/Home.astro:19`
- `src/views/ModelCard.astro:6–30`

Filenames are rendered through normal Preact expressions in `C/abx/AbxTest.tsx:597,691`. I did not establish a user-controlled raw-HTML path.

`L/state/library.ts:56–74` constructs built-in asset URLs from the checked-in manifest. The dynamic module imports reviewed use application-defined module paths.

I found no active application service-worker registration or production test-control global in the inspected source. The absence of a local production `dist/` prevents an equivalent claim about bundled output.

### 6.3. Content security policy

**CONFIRMED — configuration and source.**

`astro.config.mjs:15–34` defines restrictive defaults, same-origin connection policy, worker restrictions and WASM compilation permission.

`public/_headers:1–19` supplies framing restrictions, no-referrer behavior, cross-origin isolation-related headers and asset caching rules.

`L/analytics-policy.ts:11–18` provides a positive route allowlist.

Two discrepancies remain.

1. Hardware is public despite equipment data.
2. The `challenges` index is allowlisted while the privacy text broadly says challenges are excluded.

The index itself primarily links to challenges. `src/views/Challenges.astro:19–35`. I found no evidence that the actual ABX trial page was included in the source allowlist.

**Recommended change.** Remove Hardware from the public allowlist immediately. Clarify or remove the challenges-index exception. Apply appropriately restrictive response CSP to worker assets, preserving only the application capabilities they require.

A compromised same-origin analytics script would still share the origin's storage access. The privacy text already acknowledges that broader technical limitation in `src/content/privacy.ts:21,48`. Stronger isolation would require a deliberate origin architecture change.

---

## 7. Accessibility, bilingual content and scientific communication

### 7.1. Accessibility

**CONFIRMED.** The base styles contain explicit keyboard-focus treatment and reduced-motion rules. The 13 declared light-theme room color pairs independently calculated to approximately **5.32:1 through 13.64:1** contrast.

`src/styles/global.css:13–37,48–60,91–103,120,179`.

This calculation covers the declared foreground/background token pairs. It does not establish compliance for every rendered element, transparent overlay, disabled state, chart or text size.

The principal actionable findings are M10, N17 and N22.

I would additionally test the following state transitions in a real browser.

- ABX trial advancement while focus is on a temporarily disabled answer button.
- Profile import errors and quota-failure announcements.
- Focus restoration after inline ABX closes.
- Mobile navigation with a virtual keyboard.
- Spectrogram readout announcements with NVDA, VoiceOver and keyboard-only input.
- Operating-system reduced-motion changes while an animation is already running.

The ABX phase-heading effect exists at `C/abx/AbxTest.tsx:154`. Trial advancement within the same phase merits separate focus testing.

### 7.2. English and Spanish parity

**CONFIRMED.** The dictionary check passed for 1,631 entries with matching structural requirements. `scripts/check-i18n.mjs:18–38`.

The meaningful problems I found are shared between the two languages.

| Subject | English / Spanish evidence | Assessment |
|---|---|---|
| ABX double-blind claim | `L/i18n/en.ts:436`, `es.ts:437` | Both overstate assurance |
| Identical-audio verdict | `en.ts:458–459,517`, `es.ts:459–460,518` | Both can infer discrimination on identical material |
| Null-test guide | `src/content/guides.ts:52,64` | Both describe a high score as establishing leakage |
| Personal-run retention | `src/content/privacy.ts:13,40` | Both contradict IndexedDB behavior |
| Equipment/analytics exclusion | `src/content/privacy.ts:19–21,46–48` | Both need scope clarification |
| Dither independence | `en.ts:1296`, `es.ts:1297` | Both overgeneralize |
| True-peak factor | `en.ts:1129,1487`, `es.ts:1130,1488` | Both misidentify the meter factor |

I did not establish a Spanish-only reversal of a consequential privacy or scientific claim in the text I compared semantically.

### 7.3. Scientific content that held up

**CONFIRMED — internal consistency and source assessment.**

- The explanation of one-sided binomial probability distinguishes a p-value from the probability that a participant guessed. `L/i18n/en.ts:515`, `es.ts:516`.
- The guides appropriately distinguish measurable waveform differences from evidence of audibility. `src/content/guides.ts:23–24,36–37`.
- The digital-level warning correctly distinguishes digital measurements from physical output at the listener's ears. `L/i18n/en.ts:127–128`.
- The high-frequency perception exercise caps its offered tones at 16 kHz. `C/perception/PerceptionRoom.tsx:112,131`, `L/i18n/es.ts:1247`.
- The DSD educational path describes low-pass filtering and decimation consistently with the implementation. `L/i18n/es.ts:550,1431`, `L/dsd/decimate.ts:103–141`.

I did not independently re-establish every external hearing-threshold, codec-perception, high-resolution or historical-science assertion. That would require external literature verification, which the offline restriction precluded.

---

## 8. Build, CI, supply chain and rollback

### 8.1. Dependency and asset integrity

**CONFIRMED.**

The root `package.json:10–21` does not define an application install lifecycle script. The lockfile includes packages with install scripts, including esbuild, fsevents and workerd. See `package-lock.json:4555–4560,4770–4774,7704–7709`.

Production deployment executes `npm ci` and the build inside the deployment job. `.github/workflows/deploy.yml:21–33`.

The current CI baseline includes TypeScript, bilingual message checking, unit/reference tests, build, audit and browser runs. `.github/workflows/ci.yml:21–37,53–86`.

**Local digest verification**

| Artifact | SHA-256 prefix | Result |
|---|---|---|
| Installed `mp3.wasm` | `85e81719250b9a66` | Match |
| Installed `ogg.wasm` | `cd1f50349e58e650` | Match |
| LAME source archive | `ed3a6fa3ff2a9780` | Match |
| Wrapper source archive | `983f3f4452cceae0` | Match |

Expected digests are documented in `public/sources/README.txt:4–31`.

The licensing inventory and notices checks are materially useful. A remaining weakness is that the independently published binary hashes are not enforced as a separate immutable acceptance condition throughout the notices process. `scripts/notices/inventory.mjs:121–135`, `scripts/notices/notices.mjs:53–85`.

No direct rebuild of the codec binaries was performed.

### 8.2. Recording provenance and runtime identity

**CONFIRMED.** The 120 inspected published variants matched their declared byte lengths and SHA-256 values. The approved inventory is represented in `scripts/library/approved.json:1–9` and the asset construction/audit paths in `scripts/library/build-real.mjs:150–155,192–201`, `scripts/audit-assets.mjs:19–31`.

A runtime limitation remains. `loadVariant()` obtains decoded audio and its actual calculated digest but does not compare that digest with the expected manifest digest.

`L/state/library.ts:65–78`, `L/audio/decode.ts:155–162,171–187`.

The lossy comparison report can publish manifest-supplied identities. `C/lossy/LossyCompare.tsx:140–143`.

**PLAUSIBLE failure.** A stale cached audio asset and a newly validated manifest could cause a comparison report to identify a different file from the decoded audio. No such mismatch occurred in the checked local assets.

Compare the calculated and expected identity before attaching provenance or permitting controlled-reference status.

### 8.3. Rollback assessment

**CONFIRMED.** The historical v1 implementation at `26e4aed:src/lib/state/results.ts:5–14,17–35` opens IndexedDB version 1 and suppresses errors into empty result behavior.

The current version is 3. `L/state/results.ts:7–9,27–59`.

A historical application rollback can therefore make existing history appear inaccessible and cause saves to fail. Existing data need not be destroyed for that user-visible failure to occur.

Use forward-compatible fixes that retain the current database version or introduce an additive migration. Preserve historical records while scrubbing unnecessary terminal run material.

---

# 9. Prioritized fix plan

## Immediate hotfix

I would use these as the minimum acceptance criteria for the next production publication.

| Priority | Work | Required regression evidence |
|---:|---|---|
| 1 | Repair Stop All across duplicate starts, pending starts and scheduled sequences. H8, N4 | No source remains audible or restarts after cancellation. Interrupted perception stimuli cannot unlock answers. |
| 2 | Add playback peak protection and consistent volume preference handling. N2, N3 | Above-full-scale float fixtures and synthesized exhibits honor the documented playback policy. |
| 3 | Remove terminal personal fingerprints and migrate existing retained records. H7, M1 | Completed, invalid and explicitly discarded records contain no personal fingerprints or remaining usable keys. |
| 4 | Disable analytics on Hardware and reconcile route descriptions. H1 | Every localized personal-data route is checked against the actual generated CSP. |
| 5 | Enforce trusted production source and publication identity. C1, N18 | Only an explicitly trusted and verified release artifact reaches the production publication job. |
| 6 | Refuse formal ABX when final playback levels or material identity are uncertain. H4, H6, N1 | Quiet-tail, high-frequency-removal, edited-recording and mid-preparation source-change fixtures fail safely. |
| 7 | Correct identical-audio significance interpretation and product claims. H2, H3, N5 | Identical material never results in a claim of audible discrimination. |
| 8 | Apply memory admission to standalone ABX. M9 | Large comparisons are rejected or excerpted before large FFT and slot allocations. |
| 9 | Fix the FLAC checksum verdict and native-error normalization. N9, N15 | Missing MD5 and quota failures have truthful localized outcomes. |

A temporary restriction of formal personal-file ABX to confidently aligned, same-rate, supported mono/stereo material would be defensible while the shared final-preparation stage is implemented.

## Next release

1. Consolidate Lab and standalone ABX preparation, output verification and resume identity. H5, M8, N6–N8.
2. Repair result import validation, atomic profile handling and persistence reporting. M2–M5, N14, N19.
3. Replace the long-file spectrogram sampling policy and make CPU measurement authority explicit. M6–M7.
4. Add shared source-generation and cancellation management across exhibits. N11–N13.
5. Repair loop boundaries, interruption evidence and keyboard behavior. M10, N16–N17, N22.
6. Expose quantization, dither and clipping in export metadata and UI. N10.
7. Add worker-level failure and protocol-validation tests. M11, N12.
8. Replace weak browser assertions with measurable acceptance criteria. L3–L5, N23.

## Later

- Isolate personal workflows on an analytics-free origin if stronger third-party-script isolation becomes a product goal.
- Develop a reproducible controlled ABX validation suite that captures rendered PCM and timing distributions across engines.
- Support explicitly planned families of listening comparisons and more transparent attempt histories.
- Expand browser and assistive-technology validation across all interactive states.
- Generate licensing and scientific method descriptions from authoritative implementation metadata.
- Add independently reproducible codec rebuilds and immutable build provenance.

---

# 10. Checked and sound

The following aspects survived this pass within the stated verification limits.

| Area | Assessment and evidence |
|---|---|
| Reference DSP | **CONFIRMED.** All 177 locally executed reference cases passed. `T/reference/fft.test.ts`, `stft.test.ts`, `resample.test.ts`, `alignment.test.ts`, `loudness.test.ts`, `stats.test.ts` and the remaining reference suites. |
| ABX exact statistics | **CONFIRMED.** Tested trial-count thresholds and ordinary complete/incomplete result behavior are consistent with the intended one-sided test. `L/experiments/stats.ts:7–28,76–83`, `L/experiments/abx.ts:110–133`. |
| Independent assignment generation | **CONFIRMED.** Cryptographic random draws and fresh run IDs are implemented. `L/experiments/abx.ts:31–32,60–65`, `C/abx/AbxTest.tsx:322–327`. |
| Database concurrency | **CONFIRMED.** Concurrent same-index commits produced one accepted outcome and one advanced outcome. `L/state/results.ts:178–198`. |
| Results deletion transaction | **CONFIRMED.** Results and runs were cleared together. A stale write returned `ended`. `L/state/results.ts:93–109,179–198`. |
| Worklet shared timing | **CONFIRMED.** Common position and native sample-stepped crossfade calculations avoid independent A/B/X clock drift. `W/transport-core.js:100–158`. |
| DSD limits | **CONFIRMED.** Dedicated bounded container parsing, conversion and termination paths exist. `L/dsd/file.ts:13–68`, `L/dsd/parse.ts:102–219`. |
| GPU fallback design | **CONFIRMED by source.** Device-loss invalidation, bounded retry and CPU fallback are implemented. `L/gpu/select.ts:73–80,104–109,152–163`, `L/gpu/display.ts:53–73`. |
| Audio uploads | **CONFIRMED within inspected source.** No application-owned personal-audio upload path identified. `C/lab/AudioLab.tsx:183–225,412–435`, `L/state/library.ts:51–74`. |
| Basic privacy-oriented DOM handling | **CONFIRMED by source.** Reviewed raw HTML sources are authored/application-generated. Personal names use ordinary rendered expressions. `C/MethodCard.astro:16`, `src/views/ModelCard.astro:6–30`, `C/abx/AbxTest.tsx:597,691`. |
| Base accessibility tokens | **CONFIRMED.** Declared light-theme room foreground/background pairs meet the calculated contrast target. `src/styles/global.css:48–60`. |
| Dependency artifacts | **CONFIRMED.** Installed codec binaries and shipped source archives match the declared hashes. `public/sources/README.txt:4–31`. |
| Published library assets | **CONFIRMED.** All 120 inspected published variants matched manifest lengths and hashes. `scripts/audit-assets.mjs:19–31`. |
| Dictionary parity | **CONFIRMED.** 1,631 entries passed the in-memory parity checker. `scripts/check-i18n.mjs:18–38`. |

# 11. Verification limits

The following limitations materially affect the confidence of this report.

- **Production build.** This detached worktree contained no `dist/` directory. I did not generate one because that would violate the read-only requirement. First-pass observations about the built HTML and emitted chunks were therefore not independently repeated.
- **Live infrastructure.** No network access was used. Actual Cloudflare injection order, production headers, browser caches, telemetry payloads, GitHub event admission and production artifact identity remain unverified. The deployment-environment information supplied in the task was treated as given.
- **Browser execution.** I did not start a server, run Playwright or execute real browser contexts. Activation, overlay focus, cross-browser codecs, physical route changes and browser-specific worker behavior require browser validation.
- **Physical audio.** Digital signal outputs and switching artifacts were measured in memory. Actual audibility, device clipping, headphone levels and human discrimination were not measured.
- **GPU.** I inspected the GPU and parity paths without a physical GPU execution. I cannot quantify the actual numerical discrepancy of displayed GPU values.
- **Test suite.** The 177 reference checks are a targeted execution result. They do not establish that the complete Vitest and Playwright suites pass.
- **Coverage depth.** All requested tracked source and test contents were included in the corpus inspection. I did not manually establish every line's correctness or independently translate every one of the 1,631 bilingual messages.
- **Scientific literature and licensing.** I verified internal calculations, local evidence, notices, hashes and approval metadata. I did not independently verify external scientific references, current legal interpretations, recording rights or remote package attestations.
- **Data restrictions.** I did not inspect credentials, environment files, held recordings or unapproved recording directories. No dependencies were installed and no repository files were changed.

**Final assessment.** LabSound's most valuable engineering properties are its local processing model, independent numerical reference coverage and shared sample-clock transport. The highest-value corrective work is to make the experiment's final audible signal, persisted identity, reported statistics and privacy assurances agree with what the implementation actually delivers.