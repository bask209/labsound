# A17 release retest

**RELEASE-READY for `81f8d50`.** All six A15 findings and all three remaining A16 P1s cleared. The release has two nonblocking ABX follow-ups concerning queued-answer feedback and retention wording.

Integration `81f8d501dc534b4c8140452887b306a03aaa86df` was merged into `wp/astra-a1` at `97057ac`. The continuation merged integration `58892a3` at `b1a2aad`. The sole integration change since `81f8d50` is `docs/STATUS.md`. All build and browser measurements use the existing temporary export of `81f8d50` in `/tmp/labsound-a17.vt9sso`.

`npm run build` exited 0. Astro built 80 pages in 6.23 s. The asset audit counted 358 files, 58.72 MiB, and 100.3 KiB gzipped homepage JavaScript against a 200 KiB limit. The Firefox preflight reached the 48 kHz stereo PipeWire null sink.

## Production reachability

`git show 26e4aed:src` and inspection of its ABX and storage modules confirm that production `main` keeps the session in a component ref. Its tab storage holds a clip/variant preset and its results database opens at version 1. The round-3 implementation at `caf5a85` is outside the local `main` history. A visit served by the stated main-only releases of labsound.org cannot acquire a round-3 snapshot or live round-3 tab, including by keeping a production tab open over the update.

The automatic deploy trigger filters successful CI runs to `main`. There is also a manual `workflow_dispatch` path that checks out `github.sha` with no branch check in the workflow. Main-only automatic deployment is verifiable in Git. Main-only manual deployment and actual deployment history depend on the stated operating policy or production environment protections. No live deployment records were inspected. [Production workflow](../../.github/workflows/deploy.yml)

## Independent references

- At 48 kHz, a 6 kHz cosine and a cosine sweeping at 24,000 Hz/s through the same 6 kHz center were measured with periodic Hann windows and a common 65,536-point real FFT in NumPy/SciPy. From 1,024 to 8,192 samples the half-power width fell from 67.38 to 7.32 Hz for the steady tone and grew from 184.57 to 1,489.75 Hz for the chirp. Both use the distance between the first and last bins at or above half maximum power.
- Separate seeded sign draws at ±0.25 in each channel give equal RMS and four possible mid/side pairs. The 48,000-frame synthetic WAV had whole-file sample correlation 0.003565. Hard left and hard right each leave one channel with zero variance, so Pearson correlation is undefined.
- The conflicting-AAC fixture declares 512 delay samples and 1,024 padding samples. FFmpeg returned 4,612,096 bytes of stereo Float32 PCM, or 576,512 frames. All three timing-conflict unit cases preserved the reference PCM byte-for-byte, reported unverified timing, and left `delayRemoved` false. [AAC regression](../../tests/unit/audio-decode-trim.test.ts#L125)

## Round 5 under concurrent use

The six independent ABX cases passed in each engine. The file pair was synthetic. The completion race ran with Web Locks absent and two tabs at trial 10. Both tabs had played X. The owner answered B, downloaded the completed result, and another tab deleted history before the stale tab submitted A. The stale tab returned to setup. A reload still showed setup, with zero history rows and zero run records. Counting the ten disclosed assignments gave 4/10 in Chromium and 5/10 in Firefox. The corresponding exact binomial upper tails were 0.828125 and 0.623046875.

| After Delete all results | Chromium and Firefox storage census |
|---|---|
| Finished run | `labsound/results`, `labsound/abxRuns` and `labsound-abx-resume/keys` each had zero entries. Neither file hash, sealed assignments, trial choices nor playback counts appeared in the inventoried persistent or tab stores for the erased run. The completion screen already open in its own tab could download the same result again from memory. |
| Copied tab | The owner and history tab had empty session storage. The stale copy retained its resume pointer and `labsound.abx.answered:<id>`. Submitting its rejected answer dropped the pointer and left the UUID marker. Neither value could restore the run. |
| Listening setup | The separately saved setup name and note survived in `labsound/profiles`. `localStorage` retained `labsound.profile.active` with the selected setup. The interface provides a separate setup deletion control. |
| Unfinished run | After answering B once and confirming Leave, the tab had cleared its resume pointer. Delete all results still left an active run with B, two file hashes, 26 bytes of encrypted assignments and its key. Thus personal progress can survive this action locally. |
| Dormant QA tab with a v2 snapshot | That tab retained one answer, two hashes and ciphertext in its private session storage after deletion elsewhere. The key and run were gone. Opening the round-5 ABX page discarded the snapshot without a download or history write. The production reachability finding above applies. |

**Clock and upgrade limits.** Relative to the last answer, an independent visit at +49 h marked the run. A visit at −5 h cleared the mark. Exactly +48 h kept it fresh. After a new +49 h mark, revisiting in the answered tab at +49 h preserved trial 2 and cleared the mark. Two other visits in succession at that same advanced clock removed the run and key. The owner's next answer returned to setup without a score. Both locales still promise progress for “up to 48 hours” on Leave. Cleanup needs visits and can retain data past that time. Two genuinely distinct visits during a persistent forward clock error can also expire a run early in real time.

**Queued answer notice.** With nine committed answers, a held v3 connection blocked an additive v4 upgrade. The already-open v3 ABX page accepted a click on the tenth answer, disabled the choice and waited behind the upgrade. Neither engine showed a progress or alert message during the measured one-second hold. Releasing the holder produced the English reload notice. The run still held the nine original As and its key. No tenth answer, download or result was created. A waiting listener has no indication which other tab to close during that interval. [Database open](../../src/lib/state/results.ts#L28)

### A15 verdicts

Each row was exercised in Chromium and Firefox. The legacy cases injected the v2 storage format using a real sealed run and key. The old round-3 executable was not running in these cases. The checked-in A15 group passed 9/9 in each. The verdicts apply to the shipping upgrade path and the specific A15 reproductions. The additional queued-open and retention observations above remain relevant to release notes. [A15 browser cases](../../tests/e2e/site.spec.ts#L1424)

| A15 finding | Verdict | Evidence in both engines |
|---|---|---|
| P1 · Seven-answer v2 copy could overwrite the acknowledged eighth | **CLEARED** | Round 5 silently discarded the seven-answer snapshot and its unclaimed bare key, showed setup and wrote zero history rows. There was no route to resubmit trial 8. |
| P1 · Mixed clients could export competing scores or disclose an active X schedule | **CLEARED** | With Web Locks absent, a legacy snapshot naming an active nine-answer run gave no Continue control, download or history entry. Its rejection preserved the live record and key. The authority finished once with nine As followed by B. The old executable itself was never part of the stated production upgrade path. |
| P2 · Delete all retained a terminal run with personal data | **CLEARED** | Invalid and completed runs disappeared from history, `abxRuns` and the key store. A pending opposing final answer could not repopulate them. The storage census above gives the exact scope of erasure. |
| P2 · Export all omitted a more recent commit | **CLEARED** | One history tab displayed only `first` while another imported `second`. Exporting from the first tab without reload produced both IDs. |
| Version-change feedback and false import success | **CLEARED** | A held v1 connection produced the close-other-tabs notice in EN and ES. Releasing it preserved the row. A held round-5 connection closed on a v4 request. The obsolete history page showed the localized reload notice, including on failed import, and reported zero new writes. Resuming ABX against the newer schema also asked for reload. A queued final answer has the separate feedback gap above. |
| Single skewed visit expired progress, or an aborted removal stranded a key | **CLEARED** | A single +49 h visit retained the answer and key. The answered tab could resume. After two qualifying visits and an injected abort of the key deletion, the expired row was gone and the key remained. The next sweep removed it. |

## A16 scientific verdicts

| A16 P1 | Verdict | EN and ES in Chromium and Firefox |
|---|---|---|
| STFT peak narrowing | **CLEARED** | Frequency Universe, the STFT glossary entry and the spectrogram guide all limit narrowing to steady tones and describe a changing pitch spreading in frequency. The synthetic chirp widened from 184.57 to 1,489.75 Hz under the same window change that narrowed the steady peak. Frequency Universe displayed 11.72 Hz bin spacing at 48 kHz with a 4,096-point FFT. [English room](a17-shots/steady-en.jpg) |
| Stereo distribution and undefined correlation | **CLEARED** | Both Explore texts specify independent Gaussian noise at equal level and explicitly say the shape alone cannot establish independence. With independent binary channels, each 1,024-frame scope CSV contained exactly `(±0.25, 0)` and `(0, ±0.25)`. At pan −1 and +1, both the visible explanation and the meter's `aria-valuetext` identified the correlation as undefined because a channel was silent or constant. [Spanish hard-left reading](a17-shots/hard-left-es.jpg) |
| AAC encoder trimming | **CLEARED** | Open Science and Lossy → Investigate in both languages require coherent timing metadata and confirmation by the decoded duration. Their conflicting-evidence case retains the samples. The FFmpeg comparison above verified the exception with 512 declared delay and 1,024 declared padding samples. [Timing regression](../../tests/unit/audio-decode-trim.test.ts#L125) |

For that same conflicting file, Chromium’s native decoder returned 576,000 frames in both locales. The Lab exported exactly 576,000 and `delayRemoved: false`. FFmpeg’s baseline for its own decoder was 576,512. The invariant is preservation of the selected decoder’s output when timing conflicts. Native Firefox rejected this particular stream with `EncodingError`. The Lab showed its localized decoding error in both locales, so Firefox supplies wording and error-path evidence here.

## Creative polish

| Item | Measured outcome in Chromium and Firefox |
|---|---|
| C1 · Atlas labels | All 15 labels met 4.5:1. The lowest ratios against their opaque halo after selecting a journey were 17.75:1 in light mode and 14.89:1 in dark mode, for both locales. The desktop regressions also covered the initial state. |
| C2 · Loudness units | All eight Spanish values and units fit their 1,440 px cards. The smallest text-to-edge insets were 10.67 px in Chromium and 9.83 px in Firefox. The checked-in test also covered English and 390 px. |
| C3 · Model cards | At 390 px both locales' matching and provenance tables kept all five column headings intact in each of three labelled regions. Focus and Right Arrow scrolled each region. |
| C4 · Spanish header | At 1,440 px the header, navigation and utility rectangles stayed identical before and after playing the hidden tone and showing “Detener todo el sonido”. The header measured 1,440 × 68 px in both states. |
| C5 · Journey connector | At 390 px four consecutive 44 px rows had a four-pixel line aligned with the badge centers to within one pixel. The first and last badges had no outward extension. [Spanish mobile route](a17-shots/connector-es-390.jpg) |
| C6 · Frequency Hunter | The slider exposed both frequency limits, 200 and 6,000 Hz. Against 468 Hz, guesses of 306.0 and 2,395.1 Hz read −736 and +2,827 cents, matching `round(1200 × log₂(guess/target))`. The measured marker fractions were 0.24994 for the target, 0.12500 and about 0.72995 for the guesses. Each was within 0.005 of `log(f/200) / log(30)`. [Spanish high guess](a17-shots/pitch-es-390.jpg) |

## Journeys, overflow and privacy

Each journey used one fresh browser context from start to finish. The novice followed the four-room tour, auditioned the lossy residual, answered the loudness pairs, folded stereo to mono, completed Frequency Hunter and exercised a hearing trial. The expert analyzed and exported a synthetic file pair, inspected Fourier and DSD, opened both model cards, completed formal ABX, and used the hardware room and browser diagnostic. The expert Lab reports found the injected +480-sample lag and correlation of +1. Both ABX scores matched a recount of the revealed trials and the exact ten-trial binomial tail to within the preselected `1e-12`. [English ABX result](a17-shots/exp-abx-en-chromium-1440.jpg) · [Spanish Lab comparison](a17-shots/exp-lab-es-firefox-390.jpg)

| Journey | Completed stops | Document width checks | Same-origin GETs |
|---|---:|---:|---:|
| EN novice · Chromium 159.0.8154.6 · 1,440 px | 6/6 | 12/12 fit | 403 |
| EN expert · Chromium · 1,440 px | 6/6 | 12/12 fit | 333 |
| ES novice · Firefox 159.0 · 390 px | 6/6 | 12/12 fit | 430 |
| ES expert · Firefox · 390 px | 6/6 | 12/12 fit | 345 |

All 48 post-layout checks had zero excess document width. Of 1,511 observed HTTP(S) requests, all were GETs to the loopback snapshot and none had a query string. The observer recorded zero off-origin attempts, WebSocket attempts, synthetic filename/hash matches in URLs or headers, and uncaught page errors. It registered before navigation, recorded off-origin requests before blocking them, and disabled service workers. These counts cover the four local browser journeys. Hosted Cloudflare telemetry was outside the measurement.

## Validation commands and counts

`npm run build` passed. Before Firefox, `timeout 5 pactl info` reached PipeWire at 48 kHz, stereo, on `auto_null`. The previous browser run used 47951. It was occupied on continuation, so the resumed commands used `PW_PORT=47952 CI=1`. Playwright used one worker and zero retries. Screenshots and temporary probes used synthetic audio and the same built snapshot.

| Checked-in Playwright selection | Chromium | Firefox |
|---|---:|---:|
| A7 release blockers (Opus) | 23 passed | 23 passed |
| A14 science blockers (Opus) | 24 passed | 24 passed |
| A14 layout (Opus) | 10 passed | 10 passed |
| A16 science wording (Opus) | 10 passed | 10 passed |
| `tests/e2e/a14-creative-site.spec.ts` | 16 passed | 16 passed |
| A15 (Opus) | 9 passed | 9 passed |
| **Total** | **92 passed, 0 failed** | **92 passed, 0 failed** |

The interrupted invocation printed 108 individual passes before its output stopped. Those are all 92 Chromium cases and the 16 Firefox creative cases. The remaining Firefox invocations reported `9 passed (56.6s)` and `67 passed (9.2m)`. Matching by project, source and test title gives 184 unique passing cases.

To reproduce the checked-in selections in the snapshot, use the following commands with each of `--project=chromium` and `--project=firefox-site`, plus `--workers=1 --retries=0 --reporter=list` and the environment above.

```sh
npx playwright test tests/e2e/site.spec.ts tests/e2e/a14-site.spec.ts -g 'A7 release blockers|A14 science blockers \(Opus\)|A14 layout \(Opus\)|A16 science wording \(Opus\)'
npx playwright test tests/e2e/site.spec.ts -g 'A15 \(Opus\)'
npx playwright test tests/e2e/a14-creative-site.spec.ts
```

Independent probes used `npx playwright test -c a17.config.ts <file>` with both projects and the same worker and retry options. `round5.spec.ts` reported 12 passed, `journeys.spec.ts` reported 4 passed. `visitor.spec.ts` initially reported 12 passed and 2 failed. Both Chromium AAC probes looked for a download before the Loudness tab appeared. After waiting for the tab and enabled export button, `-g 'native conflicting AAC' --project=chromium` reported 2 passed (7.3 s). The combined independent coverage was 30 unique passing cases, 15 per engine. Product code was identical across the runs.

All Vitest invocations used `npx vitest run --configLoader native --no-cache --maxWorkers 4 <paths>`. The narrow AAC selection at `tests/unit/audio-decode-trim.test.ts:128` reported 3 passed, 76 skipped. The resume and results unit selection reported 23 passed in two files. Both are included in the broad run.

| Synthetic Vitest selection | Exact outcome |
|---|---|
| All unit and reference files, with line selections in the two mixed-source files | `Test Files 72 passed (72)`, `Tests 651 passed \| 46 skipped (697)`, 58.09 s |
| `tests/unit/audio-decode-trim.test.ts` filtered to the eight procedural catalog IDs in a temporary native config | `Test Files 1 passed (1)`, `Tests 24 passed \| 55 skipped (79)`, 7.52 s |

For the broad command, `<paths>` included every other `tests/{unit,reference}/**/*.test.ts` file plus `tests/unit/audio-samples.test.ts` at lines 37, 53 and 67 and `tests/unit/audio-decode-trim.test.ts` at lines 128, 173, 218, 259, 284 and 307. The extra 24 cases are the MP3 variants of piano-nocturne, brushed-cymbals, plucked-guitar, synth-pulse, castanets-transients, choir-pad, sweep-tones and jazz-trio. Together the selections passed **675 distinct tests**, with **0 failures**. The other 22 include recorded catalog audio or mixed-asset verification and were excluded under the synthetic-only restriction.

## HANDOFF

- **RELEASE-READY for integration `81f8d50`.** The product tree at `58892a3` is identical. There are **no remaining release blockers**. The six A15 findings and all three A16 P1s cleared, and C1–C6 passed.
- Two nonblocking follow-ups remain. Show a waiting state for an answer queued behind an upgrade, and describe the visit-based retention rule in both Leave prompts. Delete all results erases terminal records. An unfinished run, a separately saved setup, an open completed view and UUID markers in stale tabs have the lifetimes documented above.
- Deliverables are `audit/A17.md` and six JPEGs in `audit/a17-shots/`. No product source, probes or audio fixtures are part of the audit change. No API or contract change is proposed.
- Validation totals are 184 checked-in browser cases, 30 independent browser cases, 675 synthetic unit/reference cases and one successful production build. Production reachability relies on the specified deployment history. The privacy evidence covers the loopback build. Firefox’s native decoder rejected the conflicting AAC fixture.
