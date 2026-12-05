# A13 — ABX release gate for 0974def

**Hold release of `0974def`.** The A7 suite passed in both browsers, including the nine A12 regressions. Two additional cases changed which answer counted in a completed ABX result. One occurred with native Web Locks during ordinary Chromium navigation. The other occurred with Web Locks unavailable in both browsers.

The initial merge produced `5245cdf` on `wp/astra-a1`. Its asset audit rejected inherited Astra-only recordings. An isolated Git export of `0974def` passed `npm run build` with 76 pages, 353 assets, 58.55 MiB total and 97.0 KiB gzipped homepage JavaScript. Release measurements below use that export. On resumption the requested merge produced `caeeb8a` because integration had advanced to `35f3efd`, which adds a synchronous progress mirror. Its release status requires a separate retest. The checked-in A7 suite's default library comparison uses the seeded synthetic castanets. Independent listening tests use generated stereo WAVs and synthetic perception stimuli. The host reported a local 48 kHz stereo PulseAudio sink.

The exported ABX component, resume store, results store, results view, perception room and A7 test file all matched their `0974def` Git blobs. The resumed browser runs use `PW_PORT=47900 CI=1` because 47899 was occupied. `timeout 5 pactl info` succeeded before Firefox and reported a 48 kHz stereo virtual sink.

`npx vitest run --configLoader native --no-cache --maxWorkers 4 tests/unit/abx-resume.test.ts` passed all 7 tests in 1 file (375 ms).

`npx playwright test --workers=1 --retries=0 --project=chromium --project=firefox-site tests/e2e/site.spec.ts -g 'A7 release blockers' --reporter=line` reported **36 passed (5.4m)**, 18 per browser, including all nine A12 cases per browser. The interrupted run on 47899 had timed out once in Chromium waiting for the stale-handoff conflict alert at `site.spec.ts:1617`. That partial run did not establish what the copy ultimately saved.

## A12 reproductions

| A12 finding | Verdict | Evidence in Chromium and Firefox |
| --- | --- | --- |
| Output changes during Begin or before an answer | **CLEARED** | A silent channel change and a route notification during sealing both returned to setup. Changing the reported layout after X was heard invalidated the run before the next answer. |
| Two tabs continue the same run and can change its formal score | **NOT CLEARED** | The simultaneous Continue reproduction with native Web Locks cleared in both browsers. Ownership handoff in Chromium and the fallback without Web Locks still allowed a previously accepted answer to change the completed score. |
| A stale third tab overwrites the completed result | **CLEARED** | The completed ten-trial row survived both a third tab opening and an already-open resume screen continuing. |
| Clear drops a shared key | **CLEARED** | Inline Lab Clear released ownership. The other tab continued under the original ID. |
| Sweep at 48 hours plus 1 ms | **CLEARED** | Collection preserved the held run, refreshed its timestamp on answer and removed an expired unlocked control. |
| Active legacy key | **CLEARED** | Restoring a bare key upgraded it. A second seal and reload preserved the original run. |
| Abandoned keys grow across sweeps | **CLEARED** | Both browsers retained four entries while idle beyond 48 hours. The next seal swept all four and left its own. Clearing that tab left one young key and dropped the tab snapshot. |
| False invalidation under stable conditions | **CLEARED** | The independent probes completed all ten answers after restoring −18 dB on the resume page. A separate ten-answer mono run preserved the −18.1 dB setting, one-channel output and mono disclosure through the language switch. |
| Earlier A11 controls carried in A12 | **CLEARED** | Both browsers withdrew a file-backed Begin when the gain changed during sealing. Starting and clearing a different inline run in an opener copy preserved the original key and resumed trial 2 of 16. |

## Ownership and recovery

**P1 — An acknowledged answer can be replaced on navigation.** In Chromium with native Web Locks, an observer navigated away as soon as the UI showed trial 3. Session storage already held two answers, the second A. The other tab had the one-answer snapshot and resumed at trial 2. Its B for that trial appeared in the completed JSON and IndexedDB history (3/10). This navigation probe used real browser storage operations at their normal speed. `AbxTest.tsx:397` advances the UI while `persist()` starts a separate asynchronous shared write. On teardown the browser can release the document's lock before that write commits. The two tabs do not have to hold the lock at the same time.

On a second Chromium run the shared index was still 1 after navigation. Keeping the acknowledged answer would have scored 6/10, while the stored sequence scored 7/10. The exact upper binomial tail changes from 386/1024 to 176/1024. A controlled renderer crash with Web Locks active, after trial 4 appeared and before the shared write for answer 3 began its transaction, likewise allowed 5/10 to become 6/10. When shared and local progress agreed before the crash, the survivor acquired the released lock and resumed correctly.

**P1 — Copied tabs can replace an answer when Web Locks are unavailable.** With only `navigator.locks` masked and real IndexedDB working, both tabs entered trial 3. The owner submitted A. The copy submitted B for the same trial and finished first. Its answer sequence reached both JSON export and stored history. Chromium recorded 5/10 in place of 6/10. Firefox recorded 6/10 in place of 5/10. Each history contained one row. `acquireAbxRun` treats an absent Locks API as successful acquisition (`abx-resume.ts:13`). The shared progress counter records a maximum index, so two different answers at the same index appear equally current.

**P2 — A crash can lose a finished run.** The Chromium owner submitted its tenth answer. The probe delayed opening the results database, observed the durable tombstone in the separate key database and then crashed the renderer. The survivor opened fresh setup and history had zero rows. The tombstone is atomic inside its own store, but `AbxTest.tsx:409` saves the formal result in a second transaction in another database.

**P3 — The UI can acknowledge an answer after the run ends in another tab.** In Chromium with Web Locks unavailable, a controlled pause held the owner's third answer inside its live output check. The other tab abandoned the run and committed a tombstone. Releasing the check advanced the first tab to trial 4. Reload cleared its snapshot. History contained one invalid row at two answers with a null p-value.

A second probe held the third answer's shared progress write until a terminal claim committed. In both browsers the delayed write left the tombstone intact. Firefox also advanced a pending answer locally after the tombstone and kept a single invalid row. In the immediate-navigation control Firefox committed progress 2 and rejected the one-answer copy.

In the fresh-save control in each browser, the pitch and gap listening tests each produced a distinct completed row at 12/17 correct. Their thresholds matched the geometric mean of alternating reversal levels, `20 / 2**0.25` (Hz and ms respectively). The production callers of `saveResult` are ABX finalization, these perception experiments, and history import. Perception generates its UUID at finalization.

**P2 — A stale copy can retire the current copy on handoff.** In Chromium and Firefox, the shared key had durably recorded three answers and the current tab still held its three-answer snapshot. After that tab navigated away, a two-answer copy continued. It saved an invalid row at two answers and tombstoned the whole run. Returning to the current tab cleared its three-answer snapshot and opened setup.

**P2 — History import silently skips a genuine completion.** In clean Chromium and Firefox profiles, the probe imported a fixture representing an older invalid row, then imported a genuine completed history backup with that ID alongside two distinct IDs. The UI reported three imports. Two were written and the invalid row remained. An incomplete row upgraded to completed as expected. Importing the genuine completed row alone then reported one import and changed zero rows. `results.ts:74` returns the length of the input array regardless of the per-row save decision.

## Page lifecycle

Firefox placed both same-site tabs in the crashed content process. Reopening the saved standby snapshot in the surviving browser profile confirmed that a crash releases the lock and an equal-progress copy can continue. In the terminal-write interruption, history remained empty after the tombstone committed. In the progress-write interruption, the scored export recorded 3/10 in place of 4/10. This recovery batch reported 2 passed and 1 failed (53.5 s). The failed assertion required bitwise equality with the binomial tail. The exported value was 0.9453125000000011 and the exact value for 3/10 is 968/1024. The integer score and answer-sequence assertions passed.

In Chromium and Firefox, navigating away from the active owner released the native lock. The standby continued at trial 3, and Back in the original tab required ownership again. Explicitly delivering persisted `pagehide` and `pageshow` events also removed the owner's answer controls and prevented it from continuing while the standby held the lock. Same-site Back to an idle resume page confirmed the ownership check in both browsers (2 passed in 21.6 s). Those same-site navigations reloaded the document.

Cross-site Back between two local origins produced a native BFCache hit on the idle resume page in Chromium 153.0.8010.12. The restored document reported `pageshow.persisted === true` and correctly denied Continue while the owner held the lock. Chromium reported `WebLocksContention` for the former owner when the standby had acquired the lock. Firefox 159.0 reloaded both pages and enforced ownership on return (4 passed in 49.3 s across the two browsers).

With the standby only observing, both browsers released the lock on departure and reacquired it at trial 3 after Back and Continue (2 passed in 24.9 s). Chromium again reported `WebLocksContention`. Native cache restoration of an active owner and a native Firefox cache hit remain unverified.

## Validation record

The browser commands ran in `build-cache/a13-0974def` with `PW_PORT=47900 CI=1`, one Playwright worker and zero retries. The independent probes remain local to that export. Some assert the observed failure mode, so a passing probe can confirm a defect.

| Independent batch | Playwright summary | Interpretation |
| --- | --- | --- |
| `conditions.spec.ts`, `exact.spec.ts`, `lifecycle.spec.ts`, `design.spec.ts` on both projects | 33 passed, 17 failed (10.9 min) | All 26 independent A12 regression cases passed. Of the 17 design failures, 14 had an ambiguous Import button locator and three failed strict floating-point equality. |
| The 17 failed design cases after correcting the locator | 10 passed, 7 failed (4.4 min) | Four failures compared an exported log-space p-value bit-for-bit with the exact dyadic fraction. Three Firefox crash checks lost their standby renderer. |
| Firefox crash cases with the standby restored in the surviving profile | 2 passed, 1 failed (53.5 s) | The remaining failure was the exact p-value comparison documented above. The comparison was retained at its original precision. |
| Same-site idle Back, cross-site Back with another owner, and uncontested Back | 2 passed (21.6 s), 4 passed (49.3 s), 2 passed (24.9 s) | Each run included Chromium and Firefox. The native `persisted` flag distinguished cache restores from reloads. |

To repeat the local browser probes, use `npx playwright test --config a13-pw.ts --workers=1 --retries=0 --project=chromium --project=firefox-site` with the four baseline probe paths under `probes/` or with `probes/cache-reentry.spec.ts`. The native cross-site checks use `--config a13-native-history.ts probes/native-history.spec.ts`. The Firefox recovery selection is `--project=firefox-site probes/design.spec.ts -g 'renderer crash|a crash between'`. Run `timeout 5 pactl info` before Firefox.

The final synthetic-only Vitest run reported **69 files passed, 590 tests passed** (58.29 s). It included the checked-in SciPy binomial reference tests with their original tolerances. The two omitted files read or verify the shipped recording catalog. The command below reproduces the file selection in the export.

```bash
mapfile -t synthetic_suite < <(rg --files tests/unit tests/reference -g '*.test.ts' -g '!audio-samples.test.ts' -g '!audio-decode-trim.test.ts' | sort)
npx vitest run --configLoader native --no-cache --maxWorkers 4 "${synthetic_suite[@]}"
```

## HANDOFF

- **Release status for `0974def` — BLOCKED.** Both P1s changed a completed integer score. The checked-in A7 gate passed 36/36.
- **Repair and retest.** Make each acknowledged answer durable across handoff. Require exclusive ownership to score when Web Locks are unavailable, or provide an atomic alternative. Rerun both P1 cases on the intended release commit. Check the navigation fix in `35f3efd` independently.
- **Recovery and history.** Preserve the current run when discarding a stale copy. Make the terminal result recoverable after a crash, report import conflicts accurately, and suppress trial advances after terminal claims.
- **Deliverable.** `audit/A13.md` contains the release review. The temporary export contains the local probes and runner configurations. The repairs can use the existing API and contracts.
