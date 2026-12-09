# A15 · ABX release gate, round 4

**Hold `d8934e9`.** All 48 checked-in A7 cases passed. Two release blockers reproduced in Chromium and Firefox across the supported v2 → v3 migration. A stale v2 copy changed an acknowledged answer in a completed result. An already-open v2 tab and a migrated v3 tab produced different formal downloads for one run ID. In one finish order, the older download disclosed every X assignment while the v3 run was still active.

The measured snapshot was integration `e11947f`. Its ABX implementation and A7 describe match `d8934e9`. The older snapshot was `caf5a85`, the first parent of the round-4 merge. A temporary server served both static builds on one origin, selecting the build by tab. This preserves actual IndexedDB, Web Locks and browser-copied session storage across a deployment. The six Astra-only recording directories stayed outside both builds. Audio came from generated stereo WAV pairs, seeded library castanets and synthetic perception/game stimuli.

## A13 verdicts

Each exact A13 reproduction passed with current clients in **both browsers**. The release verdict includes the migration that existing visitors encounter.

| A13 finding | Verdict | Evidence in Chromium and Firefox |
| --- | --- | --- |
| P1 · An acknowledged answer can be replaced on navigation | **NOT CLEARED** | With two v3 clients, navigating at the first render of trial 3 preserved both answers through scoring. Independent native-lock Lab Clear preserved them too. During migration a seven-answer copy replayed the eighth answer after the owner navigated away. |
| P1 · Copied tabs can score competing answers without Web Locks | **NOT CLEARED** | With two v3 clients, the stale index lost and the committed answer reached history and export. Across the deployment, the copied tabs each downloaded a different completed score under the same ID. |
| P2 · A crash can lose a finished run | **CLEARED** | A real renderer crash at the final database open left trial 10 recoverable. A new renderer in the same profile continued and completed once. Independently aborting after the terminal result write was queued rolled back both stores. |
| P2 · A stale copy can retire the current copy on handoff | **CLEARED** | After the owner committed its third answer, the copy resumed at trial 4, answered B and handed trial 5 back to the owner. No obsolete invalid result was written. The legacy rollback above is a separate migration path. |
| P2 · History import silently skips a genuine completion | **CLEARED** | A completed backup replaced the invalid row and added two IDs. English reported three writes. Reimport in Spanish reported zero writes and one conflict. Independent imports also upgraded incomplete history. |
| P3 · A pending answer can advance after another tab ends the run | **CLEARED** | Releasing a held output check after a second tab invalidated the run returned the waiting tab to setup with the ended notice. Trial 4 never appeared. History had one invalid row at two answers. |

## Evidence for the release blockers

**P1 · A stale v2 snapshot can replace an acknowledged answer.** With native Web Locks, the owner showed trial 9 after answering A on trial 8. Its synchronous progress counter and its committed legacy key entry both recorded eight. After the owner navigated away, a genuine seven-answer copy was the first tab to migrate. Round 4 presented trial 8 again and accepted B. The B reached the completed download and the only history row. Migration authenticates the ciphertext and its associated config and metadata, then registers the prefix in the tab. It does not compare that prefix with either legacy progress counter. [Migration](../../src/lib/experiments/abx-resume.ts#L193)

| Evidence from the same ten assignments | Chromium | Firefox |
| --- | ---: | ---: |
| Stored score with replacement B | 2/10 | 4/10 |
| Score retaining acknowledged A | 1/10 | 3/10 |

**P1 · Two client versions can both finish, and the older one can disclose an active run.** The probes deleted the actual `navigator.locks` accessor and confirmed its absence. Both documents reached the same final trial. They answered opposite choices, fixed in advance. The following are downloaded integer scores for the **same ID within each run**.

| Finish order | Chromium | Firefox | Durable evidence |
| --- | --- | --- | --- |
| Current tab B, then older tab A | 5/10, then 4/10 | 5/10, then 6/10 | Exactly one row in each history, matching the current tab. Both downloads were completed formal results. |
| Older tab A, then current tab B | 2/10, then 3/10 | 2/10, then 3/10 | The older download contained all 10 X assignments while the v3 record still said active, held 9 answers and had 0 history rows. The later v3 score became the one history row. |

A focused repeat compared every disclosed assignment with both the eventual current download and the persisted row. All ten matched in each browser. The separately drawn repeat runs scored 7/10 then 6/10 in Chromium and 6/10 then 7/10 in Firefox.

At `caf5a85`, `retireAbxKey` accepts an absent key as a first terminal claim (`src/lib/experiments/abx-resume.ts:145`). The old `saveResult` permits local export on a database-open error (`src/lib/state/results.ts:44`). Once the database upgrades, the old client gets `VersionError`. The current transaction serializes v3 writers, while the older document can still finish from its in-memory session. [Current terminal write](../../src/lib/state/results.ts#L127)

## Transaction, sealing and import controls

| Independent check | Observed in both browsers |
| --- | --- |
| Two v3 tabs on trial 10, locks deleted | Simultaneous opposite choices committed one completed run and one matching 4/10 history row. The loser showed the ended notice. Reload opened setup silently. A separate EN/ES handoff showed the Spanish conflict and ended notices and retained the first committed answer. |
| Abort on answer 3 and on answer 10 | A native transaction was aborted after a queued put succeeded, on the run store for answer 3 and the results store for answer 10. Both UIs showed the save error and offered no result export. The database remained active at 2 and 9 answers respectively, with empty history. Reload resumed at the same trial. Retrying produced one completion with the independently expected sequence. This tested rollback without exhausting disk quota. |
| Listening conditions after commit, before render | At delivery of transaction completion the heading still read trial 3. An application volume change or device-change notification produced one invalid row at three answers with the corresponding reason and null p-value. A volume change at the same boundary on trial 10 preserved the already-committed completion in both download and history. The route notification used the browser event on a virtual audio sink. |
| Sealing with current clients | At trial 3 the session pointer contained only the run ID. The active run recorded B and A as the listener's answers. The sealed field held a 12-byte IV and 26 bytes of ciphertext for ten assignments. There was no plaintext X field, active-run download or active ID in the history export. The non-extractable AES-GCM key lives separately on the same origin. The older-tab export above is the observed disclosure. [Seal creation](../../src/lib/experiments/abx-resume.ts#L83) |
| Import and recovery | Active-ID imports of completed and incomplete rows counted as conflicts and left the run identical. Completed rows upgraded saved invalid and incomplete rows. A later invalid import could not replace the genuine completion. Restoring four rows into a clean profile created four history rows and zero runs. A genuine v2 snapshot missing its key wrote one invalid `reasonResumeLost` row at two answers. Reopening its copied snapshot cleared the pointer and showed setup without duplicating the row. |
| Perception, games and Lab history | The pitch listening test produced one completed 12/17 result with null p-value. Frequency Hunter scored in cents and left history intact. After Clear in the Lab tab, its copy completed the run. The run and history exports contained the same submitted choices and score. |

## Storage and history findings

- **P2 · Delete all results retains personal run data.** After invalidation at three answers, the UI confirmed deletion and the results store was empty. Both browsers retained B, A, B and both file hashes in the terminal `abxRuns` record. The expiry index only sweeps active records. Retain only the minimum terminal marker required for replay protection when clearing history. [History clear](../../src/lib/state/results.ts#L71) · [Sweep](../../src/lib/state/results.ts#L149)
- **P2 · Export all can omit a committed result.** A history tab initially displayed one row. Another tab imported a second. Export from the first tab still contained one row. Reload exported both. This predates round 4 and leaves durable history intact, but a user relying on that backup would miss a result. [Export action](../../src/components/ResultsView.tsx#L101)
- **Database version changes.** A held v2 connection received a 2→3 version-change event. The upgrade request was blocked and the new history page showed only “Loading…” until the holder closed. The upgrade then completed and preserved the row. Reopening the real v2 UI against v3 showed empty history and claimed one import that wrote zero rows. With an additive test v4 schema, round 4 also showed an empty list over one stored row. Its import and ABX screens reported explicit storage errors. These are availability and reporting defects in both engines. [Database open](../../src/lib/state/results.ts#L16)
- **Expiry and key cleanup.** In both engines an answer at hour 47 refreshed the expiry used by a different tab. An answer after a backward clock step preserved hour 47 as the last update. At exactly 48 hours since that update the run and key survived. A forward step to one millisecond beyond the cutoff deleted both, including a run answered moments earlier in real time. The active UI then showed the ended notice and wrote no score. Separately, aborting key deletion after a sweep removed the run left the key in both browsers across subsequent visits. The deleted run can no longer supply the ID for a cleanup retry. [Timestamp and cutoff](../../src/lib/state/results.ts#L142) · [Key cleanup](../../src/lib/experiments/abx-resume.ts#L112)

## Validation

The snapshot used Node v24.15.0. `timeout 5 pactl info` reached PipeWire's 48 kHz stereo null sink before Firefox. Chromium A7 used port 47941. It was occupied at continuation, so Firefox A7 and the independent suites used 47942. Playwright used one worker, zero retries and `CI=1`. The independent score checks counted agreement against the revealed assignments only after download and compared with the closed-form ten-trial binomial upper tail at a preselected absolute tolerance of `1e-12`.

| Command or selection | Exact outcome |
| --- | --- |
| `npm run build` in the integration export | Exit 0. 80 pages in 7.25 s, 358 assets, 58.71 MiB, 99.7 KiB gzip homepage JS against a 200 KiB budget. |
| `npm run build` in the previous-release export | Exit 0. 80 pages, 358 assets, 58.69 MiB. |
| `npx playwright test tests/e2e/site.spec.ts -g 'A7 release blockers' --workers=1 --retries=0` with each of `--project=chromium` and `--project=firefox-site` | Chromium **24 passed (3.9m)**. Firefox **24 passed (4.0m)**. |
| Independent Playwright, `probes/round4.spec.ts` and `probes/additional.spec.ts` | **24 passed, 8 failed (6.5m)**. Both browsers failed stale migration, mixed-version completion, stale history export and cleanup retry. |
| Independent Playwright, `probes/history-retention.spec.ts` | **2 passed, 4 failed (58.9s)**. Both browsers failed early legacy disclosure and history erasure. Both passed the future-schema observation. |
| Independent Playwright, same follow-up file filtered by `-g 'legacy completion'` | **0 passed, 2 failed** on early disclosure. Both repeats verified all ten disclosed X values against the final downloads and stored results. |
| `npx vitest run --configLoader native --no-cache --maxWorkers 4 tests/unit/abx-resume.test.ts` | **1 file passed, 9 tests passed.** |

The independent runs used `PW_PORT=47942 CI=1 npx playwright test --config=a15.config.ts --workers=1 --retries=0 --project=chromium --project=firefox-site` with the indicated file selections. Earlier interrupted probe development included an incorrect Play X locator. The counts above use the complete corrected runs. Temporary probes, server and text outputs are in `/tmp/labsound-a15.fIipiz`. Only this audit belongs in Git.

The synthetic-only Vitest suite reported **70 files passed (70), 603 tests passed (603), 60.31 s**. The two excluded files exercise the shipped recording catalog. Reproduce the selection in the integration snapshot with the following commands.

```bash
mapfile -t synthetic_suite < <(rg --files tests/unit tests/reference -g '*.test.ts' -g '!audio-samples.test.ts' -g '!audio-decode-trim.test.ts' | sort)
npx vitest run --configLoader native --no-cache --maxWorkers 4 "${synthetic_suite[@]}"
```

## HANDOFF

- **State and scope.** Read-only audit of integration `e11947f`, including ABX `d8934e9`. Local merge `061b516` is on `wp/astra-a1`. The deliverable is `audit/A15.md`. Integrate only the audit commit to keep the six held directories on the Astra branch. The probes remain in the temporary snapshot. There are no shared API or contract change proposals.
- **Next release gate.** Reconcile both legacy progress counters before accepting a v2 snapshot. A stale copy must leave the newer owner's progress recoverable. Establish a single terminal writer across versions, including a still-running older tab without Web Locks. Where an exclusive handoff cannot be established, start a fresh blind run with a new ID and new assignments. Retest both finish orders and verify downloads, history and the pre-terminal disclosure boundary.
- **Release-blocker status for `d8934e9` — BLOCKED.** Two P1s reproduced in Chromium and Firefox. The other findings concern local erasure, backup completeness, upgrade availability and expiry cleanup.
