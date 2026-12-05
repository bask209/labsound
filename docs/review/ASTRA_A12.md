# A12 — ABX release retest

**Hold release of `e8adb89aa595b84b318a74544fea698b56b2bb50`.** Both exact A11 reproductions cleared. Two P1 findings remain. One formal run can produce conflicting completed scores across tabs. A change in reported output layout can also go undetected through scoring.

Merge `018802b` brought integration into the Astra worktree. The build and tests used an isolated export under `build-cache/a12-e8adb89`, because the worktree also contains unrelated changes. The candidate's ABX component, resume store, results store, playback engine and A7 test file matched their Git blobs. The audio probes used generated 48 kHz WAVs.

## A11 reproductions

| Finding | Verdict | Evidence in Chromium and Firefox |
| --- | --- | --- |
| Mixed gain while Begin seals | **CLEARED** | The original file-backed probe held the completed encryption before the key write and moved Settings from −18 to −40 dB. The worklet received 0.01 linear gain. Releasing the seal showed the conditions-changed error. IndexedDB committed the addition and deletion of the same non-extractable key. There was no first trial, score or resume entry. Switching to Spanish and restoring −18 dB opened setup. |
| Opener loses its key when the copy starts a different run | **CLEARED** | After one inline answer, the new Lab tab inherited the opener's ID. Starting an independent inline run and clearing it in the copy removed only the new ID. The original key was present before Begin, after Begin and after Clear. The opener then navigated to standalone, reselected both WAVs and resumed at trial 2 of 16. |

## Output at seal and answer — NOT CLEARED (P1)

In Chromium and Firefox, setup recorded two channels. While Begin was sealing, the harness changed the reported `AudioDestinationNode.maxChannelCount` to one and delivered `devicechange`. The app accepted two answers on that reported route. After a language switch and restoration of the two-channel report, the same run exported 10 scored trials with `maxChannels: 2` and `foldedToMono: false`. In a separate run, changing the reported value to one without a notification advanced the answer count from two to three. A delivered route notification during an active trial correctly invalidated at two answers with a null p-value. These tests simulate the browser's channel report using synthetic stereo audio. The host has a virtual stereo sink.

`src/components/abx/AbxTest.tsx` reads the destination in `readOutput()` during setup or engine loading. The post-seal check (line 248) and answer check (line 277) both compare the sealed value with the same cached ref. The route listener (line 182) requires an active session, which Begin assigns after the seal. The volume comparison reads the live engine setting and correctly refused an answer at −40 dB when the trial listener missed the change.

## False invalidation at answer — CLEARED for the tested controls

Chromium and Firefox each completed all ten answers under both controls. In the stereo run the visitor changed −18 to −40 dB on the resume page, restored −18 dB, reselected both WAVs and continued. In the mono run the browser reported one output channel from setup onward. The setup warning appeared, and the persisted fractional setting of −18.1 dB survived the language switch and JSON round trip. The worklet gain matched `10 ** (−18.1 / 20)` to seven decimal places. The scored export reported one channel and `foldedToMono: true`. The slider normally uses integer dB.

## Two tabs continue the same run — NOT CLEARED (P1)

After two answers, the copied tab reselected the WAVs and continued at trial 3. Both tabs completed through the ordinary UI. The JSON exports had the same run ID and assignments, with one different answer. Chromium scored 5/10 and 6/10 (p = 0.623046875 and 0.376953125). Firefox scored 5/10 and 4/10 (p = 0.623046875 and 0.828125). These values agree with the exact upper tail of a binomial distribution with 10 trials and chance probability ½.

History had one row because `src/lib/state/results.ts:31` uses `put` with the run ID. In both browsers, opening the ABX screen in a third tab that still held the two-answer snapshot replaced the completed row with an invalid, two-answer result. `AbxTest.tsx:86` publishes that invalid resume through the same save path. This is a release blocker because one blinded experiment yields conflicting formal results and ordinary navigation can erase its completed history.

## Key loss in a live tab — NOT CLEARED (P2)

Chromium and Firefox reproduced all three cases.

- **Clear of the shared ID.** With the copy already at trial 3, clearing the original inline Lab removed the shared key. The copy could still answer in memory, but reload produced `reasonResumeLost` at three answers with a null p-value. This is distinct from the cleared A11 case, where the two active runs had different IDs.
- **48-hour sweep.** Using a controlled wall clock, an unrelated seal at exactly 48 hours preserved the original key. At 48 hours plus 1 ms the original tab saved a second answer. An unrelated tab then sealed a new run and only the new key remained. Navigating the original tab produced `reasonResumeLost` at two answers. `src/lib/experiments/abx-resume.ts:65` dates the key at creation and line 89 tests its age. Saving progress updates only the tab's resume record. Both cases lose resumability without producing a score for the lost run.
- **Legacy entry in active use.** A migration fixture stored the same non-extractable key in the old bare-key format. The original tab resumed at trial 3 and saved another answer. One unrelated seal immediately removed the legacy entry. Reload then reported `reasonResumeLost` at three answers. A successful legacy read does not upgrade the stored representation.

## Accumulation of abandoned keys — CLEARED for ongoing accumulation across sweeps

Four unfinished runs created four distinct key entries. With the clock advanced past 48 hours and no new seal, all four remained. The next seal swept the four and left only its own key. Clearing that run left zero. Collection runs after a successful seal, so there is no fixed count limit within the 48-hour window and no idle-time deletion deadline. Both browsers measured 4 → 4 → 1 → 0.

## Validation

All Playwright commands used `PW_PORT=47899 CI=1`. `timeout 5 pactl info` succeeded before Firefox. After the interruption, the probe config reused the original candidate server on `127.0.0.1:47899`. The test probes and traces are local, uncommitted artifacts.

| Command | Observed result |
| --- | --- |
| `npm run build` | Passed. 76 pages, 340 files, 58.12 MiB total and 94.6 KiB of gzipped homepage JavaScript. |
| `npx playwright test --workers=1 --retries=0 tests/e2e/site.spec.ts -g 'A7 release blockers'` | 18 passed, 9 failed (2.8m). Chromium and Firefox passed all nine each. Nine WebKit launches failed before assertions because the host lacks runtime libraries including ICU 74 and GStreamer. |
| `npx vitest run --configLoader native --no-cache --maxWorkers 4 tests/unit/abx-resume.test.ts` | 1 file passed, 5 tests passed (306 ms). |
| `npx playwright test --config=a12-pw.ts --workers=1 --retries=0 exact.spec.ts --output=test-exact` | 4 passed (36.2s). Each exact A11 reproduction ran in both browsers. |
| `npx playwright test --config=a12-resumed-pw.ts --workers=1 --retries=0 conditions.spec.ts lifecycle.spec.ts --output=test-design-resumed` | 9 passed, 13 failed (6.9m). Twelve failures reached the product assertions described above, six in each browser. One Firefox probe read the worklet before the resumed trial appeared. |
| `npx playwright test --config=a12-resumed-pw.ts --workers=1 --retries=0 --project=firefox-site conditions.spec.ts -g 'mono from setup' --output=test-mono-resumed` | 1 passed (22.8s). Waiting for the trial heading corrected the probe. The gain tolerance and product code were identical. |
| `npx vitest run --configLoader native --no-cache --maxWorkers 4 "${a12_test_paths[@]}"` | 66 files passed, 650 tests passed (75.51s). The Bash array was populated with `mapfile -t a12_test_paths < <(rg --files tests/unit tests/reference -g '*.test.ts' -g '!audio-samples.test.ts')`. The omitted four-test file includes decoding shipped recordings. This selection preserves the synthetic-audio restriction. |

## HANDOFF

**Release blocked on `e8adb89`.** Require a fresh channel report after sealing and before scoring. Give a continued run one scoring owner across tabs and prevent a stale resume from overwriting a terminal result. Preserve active resume keys during Clear and collection, including when an active tab restores a legacy key. Rerun the two-tab, route and key-lifetime cases against the fix. WebKit still needs a host with its runtime libraries.

The tracked deliverable is `audit/A12.md` on `wp/astra-a1`. No engine API or shared-contract change is proposed.
