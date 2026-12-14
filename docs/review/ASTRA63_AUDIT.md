<!-- Codex Astra 6.3 (gpt-6.3-astra, reasoning effort max, read-only sandbox), owner-requested 2026-12-14.
     Audited integration eda4ea6 (= production main bf7b15e plus docs). Kept verbatim below.

     Opus review and disposition (hotfix branch hotfix/astra63):
     - C1 deploy trust: CONFIRMED on GitHub (production environment had no branch policy, no reviewers).
       Fixed: deploy.yml requires a push-triggered CI run on main in this repository, manual runs only from main,
       checkout without persisted credentials, ancestry check against main. Production environment now limited to main.
     - H1 Hardware analytics: CONFIRMED. Fixed: removed from the public list; the route test now covers every live route.
     - H4 level matching: CONFIRMED (residualMismatchLu was hard-coded to 0). Fixed for the gating case: gains are verified
       on the gained signals, corrected, and refused above 0.1 LU. The playback-resampling case is NOT fixed yet.
     - H5 opposite polarity: Fixed by refusing inverted-polarity pairs for formal ABX.
     - H7 retained fingerprints: CONFIRMED. Fixed: finished/invalid runs become tombstones in the same transaction; older
       records are reduced on the next sweep; privacy text corrected in EN and ES.
     - H8 Stop All: CONFIRMED with a failing test. Fixed: per-sound stoppers, pending starts cancelled by Stop All.
     - M5 silent save failure: CONFIRMED. Fixed: saveResult rejects; Perception shows a message with a retry.
     - Everything else: open, pending the deeper second pass. -->

# LabSound — independent release audit

**Verdict — HOTFIX NEEDED**

The release has several confirmed failures in ABX scientific integrity, privacy isolation, local data retention and playback control. I recommend a forward hotfix, with formal ABX claims suspended until the relevant fixes are verified.

I found **no confirmed transmission of personal audio or analysis to an external service**. I did find a page where third-party analytics is permitted alongside personal equipment information, and several ways a participant can compromise a blind test.

Rolling back to the old database implementation would introduce additional problems accessing existing results.

## Scope and evidence

- Audited `integration` at `eda4ea6`. Verified that its difference from `bf7b15e` consists exclusively of `docs/STATUS.md`.
- Inspected source, workflows, tests, manifests, dependency inventory and the existing production build in `dist/`.
- Ran TypeScript checking, in-memory reference tests, IndexedDB simulations, synthetic DSP experiments and component-rendering probes.
- Made no repository changes, installed nothing and used no network access.

**CONFIRMED** means the failure was reproduced locally or established through a directly traced code path. **PLAUSIBLE** means a necessary environmental condition remains unverified.

---

# Critical

## C1. Automatic deployment lacks an explicit trusted-source check — PLAUSIBLE

**Evidence:** `.github/workflows/ci.yml:2-7`, `.github/workflows/deploy.yml:2-7,15-37`.

CI accepts both pushes to `main` and pull requests. Deployment listens for successful CI completion filtered by branch name, checks out the triggering run's `head_sha`, installs dependencies, rebuilds the application and subsequently invokes Wrangler with production credentials.

The deployment condition does not independently require that the upstream run:

- Was triggered by a push.
- Belongs to the same repository.
- Corresponds to an authorized commit on protected `main`.

**Failure scenario.** If an untrusted pull-request run satisfies the upstream branch filter and its commit is available to checkout, unreviewed code could execute in the production job before deployment. The potential consequences include unauthorized production content and compromised deployment credentials.

I could not establish whether GitHub's event filtering, repository settings and production environment protections prevent this particular path. The missing checks are confirmed. Exploitability remains unverified.

This is separate from the already tracked manual-dispatch issue.

**Suggested fix.** Require successful same-repository `push` runs on `main`, verify the trusted commit before checkout, and separate builds from credential-bearing deployment. Deploy a verified artifact from the authorized CI run. Require production environment approval where appropriate.

---

# High

## H1. Hardware exhibit permits analytics alongside personal equipment data — CONFIRMED

**Evidence:** `src/lib/analytics-policy.ts:6-18`, `src/layouts/Base.astro:22-23`, `src/views/exhibits/Hardware.astro:19-22`, `src/components/hardware/HardwareRoom.tsx:35-44,56-59,80`, `src/lib/state/results.ts:295-305`.

The analytics policy explicitly describes equipment data as private. Nevertheless, `exhibit.hardware` belongs to the public allowlist.

The Hardware component reads the active profile from local storage and displays its user-supplied name and equipment category when the relevant hardware node is selected.

Both generated pages permit the analytics script:

- `dist/en/museum/hardware.html:3`
- `dist/es/museo/equipos.html:3`

**Failure scenario.** A visitor saves an identifiable equipment profile, visits Hardware and selects their DAC or headphones. A permitted third-party script runs with access to the personal information displayed there.

This exceeds the shared-storage limitation already acknowledged in `docs/DECISIONS/ADR-007-analytics-route-isolation.md:13-19`. The personal information is also in the page's DOM.

I found no evidence that the beacon actually transmits this information.

**Suggested fix.** Remove `exhibit.hardware` from the allowlist immediately. Add both localized URLs to the private-route injection tests. For a technical guarantee covering stored personal data everywhere, adopt ADR-007's separate-origin architecture or remove analytics.

## H2. Sealed ABX assignments remain recoverable before completion — CONFIRMED

**Evidence:** `src/lib/experiments/abx-resume.ts:89-123,205-250`, `src/lib/experiments/abx.ts:136-148`, `src/components/abx/AbxTest.tsx:106-110,268-290`, `tests/unit/abx-resume.test.ts:72-94`.

AES-GCM protects the assignment ciphertext. However, its non-exportable `CryptoKey` is stored in an IndexedDB database accessible to the same browser origin and permits decryption.

The application reconstructs the complete assignment sequence when reading an active run. This happens before the participant confirms continuation and before the resume flow obtains its ownership lock.

**Reproduction.** I created a synthetic ten-trial run, committed one answer and invoked the ordinary resume implementation. The restored session contained all ten original assignments, including the nine unanswered trials.

The existing unit test establishes that raw key export fails. That property does not prevent use of the key for decryption.

There is a second, independent disclosure channel. `AbxTest.tsx:228-231,363-371` routes X to identifiable duplicate slots. `src/lib/playback/engine.ts:288-292,411-422` masks the public snapshot, while `public/worklets/transport-core.js:64-72,176-180` processes and reports the underlying identity.

**Failure scenario.** A participant with control of their own browser can establish X's identity independently of what they hear, including during an otherwise identical-material null test.

**Suggested fix.** Eliminate identifiable X routing messages, minimize the lifetime and scope of plaintext assignments, avoid decrypting future assignments during initial restoration, and restrict access to internal session snapshots.

There is an architectural limit here. A completely local application running on a participant-controlled browser cannot guarantee secrecy against that participant controlling execution and storage. Describe the resulting protocol accurately as a self-administered blind test unless that trust model changes.

## H3. Previously committed ABX answers are outside authenticated encryption — CONFIRMED

**Evidence:** `src/lib/experiments/abx-resume.ts:101-114,209-223`, `src/lib/state/results.ts:179-197`, `src/lib/experiments/abx.ts:123-139`.

The authenticated data covers configuration and resume metadata. Assignment ciphertext is authenticated. The evolving answer list is stored separately in plaintext.

Resume reconstructs the trial index from the answer list's length and accepts its contents when rebuilding scored trials.

**Failure scenario.** A participant who controls local storage can alter prior answers or restore an earlier answer state while preserving the original assignments. The reconstructed session subsequently scores these answers as ordinary committed trials.

The transaction's index check handles competing application instances. It provides no protection against historical storage modifications.

**Suggested fix.** Authenticate the evolving answer record, bind each entry to the run and trial index, validate its structure on restoration and invalidate inconsistent histories. Explicitly acknowledge that a participant capable of restoring all browser state can still defeat purely local rollback protection.

## H4. ABX accepts materially unequal loudness while reporting a perfect match — CONFIRMED

**Evidence:** `src/lib/loudness/bs1770.ts:158-165,220-238`, `src/lib/compare/pipeline.ts:71-100`, `src/lib/worker-client/compare.ts:132-176`, `src/components/abx/AbxTest.tsx:180-187,226-231`, `src/lib/i18n/en.ts:475`.

`decideGain()` sets `residualMismatchLu` to zero unconditionally. Both comparison implementations calculate post-gain loudness but leave eligibility independent of the measured residual mismatch.

I reproduced two distinct failures using the shipped DSP implementation.

| Synthetic comparison | Reported decision | Measured mismatch |
|---|---|---:|
| Two-second 48 kHz noise with a quieter tail, candidate amplified 100× | Matched, residual 0 LU | **4.585 LU** |
| 96 kHz noise with an added 36 kHz component, played at 48 kHz | Matched, residual 0 LU | **2.751 LU** |

In the first case, gating changes which blocks contribute to integrated loudness after gain application. In the second, playback resampling removes energy that influenced the original level decision. The resampling happens subsequently in `src/lib/playback/engine.ts:153-165`.

**Failure scenario.** Participants can distinguish versions through a substantial level difference while the application assures them that levels are matched.

**Suggested fix.** Measure the actual playback-rate overlap after all gain and resampling operations. Record the measured residual mismatch, verify true-peak headroom again and refuse formal ABX whenever the final difference exceeds a documented tolerance. Add both cases to the regression suite.

## H5. Opposite-polarity material produces a switching identity cue — CONFIRMED

**Evidence:** `src/lib/alignment/xcorr.ts:132-139,173-189`, `src/lib/compare/pipeline.ts:71-84`, `public/worklets/transport-core.js:125-147`, `docs/DECISIONS/ADR-004-switch-crossfade.md:4-6`.

Alignment selects peaks by absolute correlation. The comparison pipeline records inverted polarity without correcting or rejecting it.

The linear crossfade preserves level for positively correlated versions. Opposite-polarity versions cancel near its midpoint.

**Reproduction.** I compared a noise recording with its exact polarity inverse. The application returned an eligible, matched pair with correlation approximately −1. I then rendered both switch cases through the actual `TransportCore`.

| Measurement | Opposite-polarity switch relative to identical switch |
|---|---:|
| Midpoint amplitude | −47.57 dB |
| RMS over central 48 samples | −18.84 dB |
| RMS over complete 240-sample crossfade | −4.29 dB |

**Failure scenario.** The transition itself supplies a distinguishing cue during formal testing. The rendered difference is confirmed. Its perceptibility on particular equipment remains untested.

**Suggested fix.** Reject opposite-polarity pairs for the standard protocol, or offer an explicitly documented polarity-normalized comparison. Include transition-energy tests covering negative correlation and partially decorrelated material.

## H6. ABX can record different material from the audio actually tested — CONFIRMED

**Evidence:** `src/components/abx/AbxTest.tsx:158-188,268-295,314-337,486-493,577-619`.

Two ordinary interface paths violate material consistency.

- During asynchronous preparation, the source, clip, variant and file controls remain enabled. The comparison uses the earlier selection. Begin constructs its recorded material and file hashes from later component state.
- A failed library resume returns to configuration while retaining the resume session. A subsequent preparation can supply different material. The resume function verifies file hashes only when the *original* source was personal files.

**Failure scenario.** A visitor begins loading an identical-FLAC null comparison and changes the selection before preparation completes. The resulting run can play identical audio while identifying the candidate as MP3. A failed library resume can also combine answers from different comparisons under one run ID.

**Suggested fix.** Freeze a single prepared-material object containing audio identities, hashes, range, gains, source and variant. Disable configuration while preparing and reject superseded jobs. Require an exact match against the original preparation whenever resuming.

## H7. Finished and invalid runs retain personal file fingerprints indefinitely — CONFIRMED

**Evidence:** `src/content/privacy.ts:13,40`, `src/components/abx/AbxTest.tsx:334-337,432-438`, `src/lib/state/results.ts:185-196,202-224`, `src/lib/experiments/abx-resume.ts:131-149`.

Both privacy translations describe an in-progress session-storage record removed upon finishing or starting another test.

In practice, the persistent `abxRuns` record retains metadata, file fingerprints, answers and sealed ciphertext after termination. Finalization changes its status and deletes the key. Expiry processing examines only `active` and `starting` records.

**Reproduction.** After completing a synthetic ten-trial file run, deleting its key and running two future expiry sweeps, the terminal record still contained both fingerprints and all ten answers. The invalidation path retained the same sensitive metadata.

**Failure scenario.** A person using a shared computer finishes a test believing its temporary fingerprints have disappeared. They remain in IndexedDB until explicit deletion or site-data clearance.

**Suggested fix.** Remove sensitive run state in the same transaction that records the terminal result. Retain only a minimal tombstone where necessary for concurrency. Purge existing terminal metadata during migration and correct the bilingual privacy disclosure.

## H8. Stop All can leave synthesized audio running — CONFIRMED

**Evidence:** `src/lib/state/audio.ts:20-46,58-64`, `src/lib/state/synth.ts:21-24,55-74,99-112`, `src/components/perception/PerceptionRoom.tsx:105-112`.

The active-sound registry holds one stop function per string ID. Synthesized playback registers after asynchronous audio-context initialization.

Two pending starts with the same ID can create separate sources. The later registration replaces the earlier stop function.

**Reproduction.** With a Web Audio mock delaying context startup, two overlapping starts registered one active sound. After `stopAll()`, the registry reported zero while an earlier source remained running.

Finite sounds have a related race where the previous source's completion handler can unregister its replacement.

**Failure scenario.** Rapid interaction with the masking controls during startup can leave a looping signal outside the global Stop button and Escape handling.

**Suggested fix.** Register individual playback instances with unique ownership tokens. Cancel pending starts on global stop, serialize overlapping starts and ensure completion handlers can remove only their own registrations.

---

# Medium

## M1. Abandoning a personal-file ABX run breaks the promised resume flow — CONFIRMED

**Evidence:** `src/lib/i18n/en.ts:499-500`, `src/lib/i18n/es.ts:500-501`, `src/components/abx/AbxTest.tsx:146-151,502-512`, `src/lib/experiments/abx-resume.ts:30-44,182-187,261-274`, `src/lib/state/results.ts:163-173,202-220`.

Abandoning deletes the tab pointer. Without a pointer, automatic discovery searches only active library runs.

Answered runs also acquire a persistent tab marker that exempts them from expiry processing. Expiry of unprotected runs requires two distinct visits beyond the cutoff.

**Reproduction.** After committing one personal-file answer and discarding the pointer, normal resume discovery returned `null`. The database record remained active and unmarked for expiry even with the clock advanced 72 hours in the same tab.

**Failure scenario.** A participant accepts the explicit assurance that progress can be resumed, loses the normal route back to that run, and leaves fingerprints and answers behind.

**Suggested fix.** Distinguish Pause from Discard. Preserve a discoverable reference for paused personal-file runs, delete discarded records and keys, and enforce the documented age limit independently of indefinitely retained tab markers.

## M2. Imported JSON can break My Results and fabricate significant scores — CONFIRMED

**Evidence:** `src/lib/state/results.ts:62-64,243-270`, `src/components/ResultsView.tsx:41-55,84-89,131-138`, `src/lib/i18n/index.ts:15-23,42-44`.

Import validation checks a small subset of fields. The subsequent JSON serialization round trip preserves unknown properties despite a comment promising field filtering.

I verified that the importer accepted and persisted:

- A malformed date that subsequently throws `RangeError` during date formatting.
- An unknown material identifier that causes translation lookup to throw.
- A completed ten-trial record with zero correct answers and `pValue = 0`.

The actual one-sided probability for zero correct answers is 1.

**Failure scenario.** Importing a malformed or incompatible export can leave a persistent row that breaks history rendering. Fabricated statistics can also enter equipment significance summaries and supersede invalid records.

I found no demonstrated script execution or prototype pollution through this path.

**Suggested fix.** Construct allowlisted records, enforce matching identifiers and valid dates, validate nested objects and trial consistency, recompute supported statistics, and quarantine invalid rows during rendering. Distinguish unverifiable imported results from locally completed tests.

## M3. Profile imports can overwrite existing notes and partially commit — CONFIRMED

**Evidence:** `src/components/ResultsView.tsx:41-55`, `src/lib/state/results.ts:256-278,290-292,308-325`.

Profiles are saved individually with `put()` before the results transaction begins. Matching profile IDs overwrite existing local records.

**Failure scenario.** Importing an older backup replaces recently edited equipment notes. A subsequent quota failure prevents result import, leaving the profile changes committed despite the error.

**Suggested fix.** Validate the complete import first. Commit profiles and results together in one transaction with explicit conflict handling and separate imported/skipped counts.

## M4. ABX results can be attributed to the wrong equipment — CONFIRMED

**Evidence:** `src/components/abx/AbxTest.tsx:322-337,486-493,635,675`, `src/lib/state/results.ts:62-64,191,295-305`, `src/components/ResultsView.tsx:86-89`.

Setup displays the active equipment profile. The run does not freeze that profile. Final storage resolves it again, and the single-result JSON download omits that attribution.

**Reproduction.** Changing the simulated active profile between Begin and completion caused the completed record to acquire the later profile.

**Failure scenario.** Changing the active setup in another tab, or resuming after a setup change, can silently assign previous listening evidence to different equipment.

**Suggested fix.** Capture an explicitly nullable profile snapshot at consent, authenticate it with the run, and use that snapshot consistently for history and export. Do not assign the current local profile to historical imports lacking attribution.

## M5. Perception results silently disappear on storage failure — CONFIRMED

**Evidence:** `src/lib/state/results.ts:67-85`, `src/components/perception/PerceptionRoom.tsx:44-69`.

`saveResult()` catches storage errors and returns `true`. The Perception component calls it without awaiting or checking the result.

**Reproduction.** Simulated IndexedDB denial returned success without storing a record.

**Failure scenario.** A visitor completes a lengthy staircase experiment, sees a threshold, leaves the page and discovers that the result was never saved. The component provides no independent result download.

**Suggested fix.** Return an explicit persistence outcome, display a localized failure and retain an exportable in-memory result with a retry option.

## M6. Interactive desktop spectrogram reports GPU values as measurements — CONFIRMED

**Evidence:** `src/components/lab/AudioLab.tsx:238,333-343,361-367,557-561`, `src/components/spectro/SpectroView.tsx:33-36,120-122,229-257,335-339,380`.

The component documents CPU-authoritative cursor measurements. Its implementation enables the CPU probe only when the view is noninteractive.

The wide desktop Lab supplies an interactive viewport. Consequently, numeric cursor data and its accessible live announcement come directly from the GPU grid.

**Reproduction.** I rendered the component with silent original PCM and a deliberately inconsistent GPU grid containing −38 dBFS. The interactive readout announced **−38.0 dBFS**.

The selector's validation provides incomplete protection:

- `src/lib/gpu/parity.ts:14-17,109-128` checks a 1024-point rectangular STFT.
- The Lab uses a centered 2048-point Hann STFT.
- `src/lib/gpu/parity.ts:135-148` times a larger batch without validating the resulting values or confirming the effective timing backend.
- `src/lib/gpu/select.ts:113-126` accepts the combined verdict.

**Failure scenario.** A device-specific error outside the probe configuration can appear as a precise user-facing measurement.

The authority violation is confirmed. I did not establish that a particular physical GPU produces incorrect values.

**Suggested fix.** Always compute numeric cursor measurements from the original PCM on CPU, including interactive viewports. Test parity on representative display configurations and require confirmed GPU execution during speed measurements.

## M7. Longer recordings have spectrogram intervals that are never analyzed — CONFIRMED

**Evidence:** `src/components/lab/AudioLab.tsx:50,329-348`, `src/components/spectro/SpectroView.tsx:22`, `src/lib/worker-client/operations.ts:19-37`, `src/lib/dsp/stft.ts:9-18`, `src/components/spectro/coordinates.ts:7-24`.

The Lab limits the display to approximately 1,024 columns by increasing hop size while retaining the 2,048-sample FFT window.

**Reproduction.** A 60-second, 48 kHz recording produces a hop of 2,816 samples. Consecutive analysis windows leave a gap of 768 samples, or 16 milliseconds.

A full-scale impulse at sample 1,408 disappeared from every one of the 1,023 computed frames. All spectrogram bins remained at the −200 dB floor.

**Failure scenario.** A visitor inspecting a transient, click or dropout sees silence in the spectrogram. Zooming the existing grid cannot recover the missing observation.

**Suggested fix.** Analyze overlapping windows and reduce them into display columns using appropriate peak-preserving aggregation. Recompute higher-resolution data for zoomed intervals.

## M8. Audio Lab loops can carry into inline ABX — CONFIRMED

**Evidence:** `src/components/ClipPlayer.tsx:28-33,72-82`, `src/components/lab/AudioLab.tsx:544-547,565-574`, `src/components/abx/AbxTest.tsx:212-231,314-325`, `src/lib/playback/engine.ts:161-165,256-285`, `public/worklets/transport-core.js:48-63,112-117`.

The Lab player sets a loop on the shared engine. Ownership transfer removes its controls. The first ABX preparation stops the engine without explicitly clearing that existing loop.

**Failure scenario.** A user loops a selection in the Lab and begins inline ABX. Playback can remain constrained to that selection while the recorded experiment range describes the complete overlap. A shorter comparison can instead fail loading because the old loop extends beyond it.

**Suggested fix.** Explicitly clear the transport loop when ABX takes ownership. If selection-based ABX is supported, freeze and record the selected interval as part of the experiment conditions.

## M9. Standalone file ABX bypasses the Lab's memory admission checks — CONFIRMED

**Evidence:** `src/components/abx/AbxTest.tsx:158-181,221-231`, `src/lib/audio/decode.ts:17-27,130-148`, `src/lib/alignment/xcorr.ts:47-52`, `src/lib/dsp/fft.ts:3-8`, `src/lib/dsp/fft-core.ts:18-20`, `src/lib/memory/budget.ts:5-6,64-71`.

Standalone ABX uses the direct decoder and synchronous comparison pipeline. Its playback copies use a no-op admission callback. The worker comparison's explicit allocation guards are in `src/lib/worker-client/compare.ts:104-111`.

For two three-minute 48 kHz mono files, alignment requires an FFT of size \(2^{24}\).

| Allocation | Memory |
|---|---:|
| Real and imaginary working arrays | 256 MiB |
| Bit-reversal and trigonometric tables | 256 MiB |
| Combined FFT allocation | **512 MiB** |

That excludes decoded audio, comparison outputs and playback copies. The application's default device budget is 256 MiB.

**Failure scenario.** A modest pair of WAV files can trigger excessive allocation and a synchronous main-thread stall, particularly on mobile devices. Actual browser termination depends on available resources.

**Suggested fix.** Route the standalone experiment through the bounded worker pipeline, account for all retained and worklet PCM copies, and offer excerpt selection before expensive allocations.

## M10. ABX keyboard shortcuts override unrelated controls — CONFIRMED

**Evidence:** `src/components/abx/AbxTest.tsx:522-533,645-669`, `src/scripts/shell.ts:59-69`, `src/layouts/Base.astro:111-125`.

The trial installs a window-level keyboard listener without checking the event target, open dialogs or whether another control has consumed the event.

**Failure scenario.** Space on a focused settings or other native button is intercepted and prevented. Numeric answer shortcuts remain active while the settings dialog is open when the listening gate permits an answer.

**Suggested fix.** Scope shortcuts to the appropriate experiment context. Ignore editable controls, unrelated interactive elements, consumed events and open modal dialogs. Ensure equivalent keyboard and assistive-technology access to every action.

## M11. Worker responses lack the document's network CSP restrictions — CONFIRMED

**Evidence:** `astro.config.mjs:15-34`, `public/_headers:1-11`, `src/lib/worker-client/index.ts:201`, `src/lib/encode/index.ts:12`, `src/workers/encode.worker.ts:12-18`.

The document's meta CSP restricts connections to the current origin. The HTTP policy applied to worker script resources contains no `connect-src`, `default-src` or `script-src` restriction.

**Failure scenario.** A future regression or compromised dependency executing inside an external worker that processes personal PCM would lack this independent network restriction.

The current worker fetches I traced target local assets. This finding concerns defense in depth.

**Suggested fix.** Apply an appropriate response-level CSP to worker assets, preserving necessary local module imports and WebAssembly compilation. Test outbound connection refusal inside the actual analysis and encoder workers.

---

# Low

## L1. Production workflows use mutable action tags — CONFIRMED

**Evidence:** `.github/workflows/ci.yml:16-20,38,47,63-68,87`, `.github/workflows/deploy.yml:21-28`.

Checkout, Node setup and artifact upload use `@v4` references.

**Failure scenario.** A changed upstream tag can modify the build or production job independently of the reviewed repository and npm lockfile.

**Suggested fix.** Pin reviewed action commit SHAs, automate reviewed updates and disable checkout credential persistence where unnecessary.

## L2. Fourier animation ignores reduced-motion preferences — CONFIRMED

**Evidence:** `src/components/fourier/FourierFactory.tsx:32,90-97,129-149,216-217`, `src/styles/global.css:179-181`, `src/lib/state/depth.ts:49-51`.

The phasor starts with motion enabled. The global reduced-motion rule affects CSS animations and transitions, while this animation uses `requestAnimationFrame`.

**Failure scenario.** A visitor requesting reduced motion receives continuous phasor movement until manually pausing it.

**Suggested fix.** Initialize motion from the existing reduced-motion helper and respond to preference changes. Preserve the explicit animation control.

## L3. Analytics and ABX cleanup tests overstate their coverage — CONFIRMED

**Evidence:** `tests/e2e/site.spec.ts:6-12,589-609,1685-1694`, `src/lib/i18n/routes.ts:10-61`.

The test named “analytics policy covers every route” enumerates 33 route pairs. The live route table contains 39. Twelve localized pages fall outside that enumeration.

Its expected-policy regular expression also classifies Hardware as public, preserving H1.

The inline ABX clear test verifies the session pointer's removal without inspecting the persistent run and key databases.

**Failure scenario.** CI can remain green while an omitted page acquires analytics privileges or sensitive unfinished records survive Lab clearing.

**Suggested fix.** Generate the tested route list from the live route registry, maintain an independent privacy classification, and inspect both databases after every clear, discard, completion and expiry scenario.

## L4. GPU availability skips and fixed-delay tests can hide regressions — CONFIRMED

**Evidence:** `tests/e2e/gpu.spec.ts:25-30,51-52,92-93`, `src/lib/gpu/index.ts:27-48`, `src/lib/gpu/device.ts:49-80`, `tests/e2e/gpu-diagnostic.spec.ts:4,64-68`, `tests/e2e/site.spec.ts:2186-2209`.

GPU tests use the application's own availability implementation as their skip condition. Several initialization failures collapse into an unavailable result.

The provenance race test delays a particular 20 ms timeout and waits 2.5 seconds. The current analysis path in `src/components/lab/ProvenancePanel.tsx:28-42` and `src/components/lab/AudioLab.tsx:653-656` has no corresponding 20 ms scheduling dependency.

**Failure scenario.** A GPU initialization regression can suppress the numerical tests intended to catch it. The stale-result test can pass without establishing that the intended late completion occurred.

**Suggested fix.** Separate independent environment capability detection from application probe assertions. Require actual GPU execution on a designated capable runner. Replace delay-based race testing with controlled worker completion barriers.

## L5. Cross-browser coverage excludes important fixtures — CONFIRMED

**Evidence:** `playwright.config.ts:17-23`, `.github/workflows/ci.yml:53-86`, `tests/e2e/site.spec.ts:2061-2063`.

The Firefox and WebKit site projects select only particular filename patterns. Dedicated accessibility, Lab workspace, encoding and GPU diagnostic suites are outside that selection. The renderer-crash recovery scenario explicitly skips WebKit.

**Failure scenario.** A WebKit-specific workspace or accessibility regression can ship despite the blocking cross-browser job passing.

The WebKit renderer-crash skip has a documented technical justification. I found no evidence that it conceals a particular crash-related production defect.

**Suggested fix.** Expand the cross-browser selection where supported, report skip counts by reason, and use database interruption or page-termination simulations for recovery behaviour that cannot be reproduced with WebKit renderer controls.

## L6. Licensing documentation contradicts shipped components — CONFIRMED

**Evidence:** `docs/LICENSING.md:8,14`, `public/third-party-licenses.txt:6-16,629-634,1298`, `public/sources/README.txt:4-31`, `scripts/library/approved.json:1-9`.

The licensing document describes eight generated clips and states that no LGPL/GPL code ships. The production inventory contains LAME under the GNU Library General Public License v2, together with seven approved real recordings.

The distributed notices and source archives correctly acknowledge LAME.

Additionally, `scripts/notices/inventory.mjs:121-135` and `scripts/notices/notices.mjs:53-85` validate the build trace, codec identification, wrapper version and source-archive digests without independently enforcing the published WASM binary digests.

**Failure scenario.** A maintainer or downstream redistributor relying on the licensing document can omit relevant obligations. A changed binary with corresponding updated build-trace evidence could escape the independent digest check.

**Suggested fix.** Update or generate the licensing inventory from the authoritative production inventory. Verify emitted WASM digests against the published binary manifest in CI.

---

# Checked and found sound

| Area | Verified result |
|---|---|
| **Core private-page CSP** | Inspected all 78 localized generated pages, plus root and 404. The generated policies matched the current allowlist. Lab, ABX, My Results, Your Hearing, Perception and Loudness Illusion exclude the beacon. No `unsafe-inline` permission was found in the checked policies. `astro.config.mjs:15-34`, `src/layouts/Base.astro:22-23`. |
| **Personal audio transport** | File handling reads browser buffers and transfers work to local workers. Traced network fetches target library or codec assets. Exports use local Blob downloads. No personal-data network sink was identified. `src/components/lab/AudioLab.tsx:183-202,412-435`, `src/lib/state/library.ts:51-74`, `src/lib/state/depth.ts:53-59`. |
| **HTML injection** | Filename and profile output uses normal Preact rendering. Reviewed raw HTML insertion paths use application-generated content or checked-in documents. No demonstrated XSS or prototype pollution. `src/components/abx/AbxTest.tsx:597,691`, `src/views/ModelCard.astro:6-9,21-30`. |
| **ABX randomness and statistics** | Fresh UUID generation, cryptographic independent assignments and ordinary incomplete-result redaction are implemented. All offered trial counts matched independent binomial calculations to approximately \(2.5\times10^{-15}\) maximum absolute error. `src/components/abx/AbxTest.tsx:322-327`, `src/lib/experiments/abx.ts:31-32,60-65,110-133`, `src/lib/experiments/stats.ts:7-28,76-83`. |
| **Database migrations** | Simulated v1 and v2 upgrades preserved existing records and created the required v3 stores. Blocked upgrades produced `E_DB_BLOCKED`. Competing answer commits produced one accepted and one stale outcome. `src/lib/state/results.ts:27-59,179-198`. |
| **Delete all results** | The primary transaction clears history and every ABX run. A subsequent stale answer returned `ended`. Key cleanup is separate and best-effort, with orphan collection on later visits. Profiles have independent deletion. `src/lib/state/results.ts:93-109,327-329`, `src/components/ResultsView.tsx:64-69`, `src/lib/experiments/abx-resume.ts:135-155`. |
| **DSP fundamentals** | All 109 locally executed reference cases passed across FFT, STFT, resampling, alignment, loudness and statistics. Additional signed-lag experiments at −193, 0 and +256 samples agreed with the comparison trimming convention. `src/lib/alignment/xcorr.ts:121-139`, `src/lib/compare/pipeline.ts:71-78`. |
| **GPU fallback** | Device-loss handling invalidates the active session, permits a bounded retry and supports CPU fallback. Numeric Lab analysis exports use the CPU analysis path. `src/lib/gpu/select.ts:73-80,104-109,152-163`, `src/lib/gpu/display.ts:53-73`, `src/components/lab/AudioLab.tsx:297-312,412-435`. |
| **Shipping dependencies** | All 535 non-root lockfile entries had integrity information and npm registry resolution. The notices checker verified 16 components against 113 shipped JavaScript chunks. Both emitted codec WASMs matched the published digests and installed package binaries. The two source archives matched their published hashes. `package.json:22-45`, `scripts/notices/check.mjs:18-27`, `public/sources/README.txt:4-31`. |
| **Audio provenance** | All 120 published library variants and four DSD fixture files matched their manifest hashes in the checked public/build assets. The seven real recording IDs correspond to the approved inventory. No unapproved recording was identified in that inventory. `scripts/library/build-real.mjs:150-155,192-201`, `scripts/audit-assets.mjs:19-31`, `public/audio/CREDITS.txt:1-15`. |
| **Internationalization and types** | TypeScript checking passed. The in-memory execution of the dictionary parity checks passed for 1,631 messages, including matching keys and placeholders. `scripts/check-i18n.mjs:18-38`. |
| **CI baseline** | CI uses read-only repository permissions, ordinary `pull_request` events and a high/critical dependency audit gate. No `pull_request_target` trigger was found. `.github/workflows/ci.yml:2-7,24-33`. |

## Rollback assessment

**CONFIRMED — rolling back to the historical v1 storage implementation makes existing v3 history inaccessible.**

The historical implementation at `26e4aed:src/lib/state/results.ts:5-14,17-35` explicitly opens IndexedDB version 1 and suppresses failed history reads by returning an empty list.

Opening the simulated v3 database through the older version produces `VersionError`. Existing data survives, but the old application can present apparently empty history and silently fail subsequent saves.

A forward-compatible hotfix is the safer release strategy.

---

# Verification limits

- **Live hosting.** Network access was prohibited. I could not verify Cloudflare's actual injection position, production response headers, telemetry payloads, cache behaviour or equality between the deployed site and the local artifact. The existing build audit is dated December 10 in `dist/asset-audit.json:2`.
- **CSP ordering.** The generated theme initialization precedes the meta CSP in `dist/en/lab.html:1-3`. Actual edge modifications before that policy remain unverified.
- **Browser execution.** I did not run Playwright, launch a local server or perform physical-device listening tests. The DSP, transport, storage and rendering reproductions used in-memory execution of repository code, with simulated browser facilities where necessary.
- **Full Vitest suite.** I ran the six reference suites through an in-memory assertion harness to preserve the read-only and environment-file restrictions. The 109 passing cases are a targeted result, not a claim that the complete Vitest suite passed.
- **Physical GPU, accessibility and timing.** Device-specific numerical errors, real device-loss recovery, auditory detectability, screen-reader behaviour and browser timing side channels still require hardware or browser verification.
- **GitHub protections and dependencies.** Repository secrets, production environment approvals, upstream event payloads, current vulnerability advisories and remote package attestations were outside the permitted inspection.
- **Licensing.** Verified local notices, checksums, source packaging and recorded approvals. I did not independently re-establish recording rights from external sources or rebuild LAME with Emscripten 2.0.8. The latter limitation is acknowledged in `public/sources/README.txt:69`. No held recordings directory was inspected.

## Recommended release order

1. **Immediately** remove Hardware from the analytics allowlist, harden automatic deployment and repair Stop All.
2. **Before restoring formal ABX assurances** address assignment visibility, answer integrity, material consistency, loudness verification, switching cues and persistent fingerprints.
3. **In the same corrective release** repair resume semantics, import validation, equipment attribution and CPU-authoritative spectrogram measurements.
4. **Before declaring the release verified** add regression tests for the reproduced failures and obtain browser, hardware and hosted-CSP evidence.

The strongest reason for a hotfix is the combination of reproducible scientific failures and a misleading retention guarantee. The underlying numerical kernels and database transaction design are sufficiently sound to support targeted correction without a broad rollback.