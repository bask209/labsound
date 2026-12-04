# A11 — ABX release retest

**Hold integration `f86ee5fa64483d8ecae3151bdc361dc9157bcbf2`.** Clear while Begin is sealing is **CLEARED**. Formal ABX listening conditions are **NOT CLEARED**. Chromium and Firefox both scored a single test whose first two answers used −40 dB and whose last eight used −18 dB.

## Clear while Begin is sealing — CLEARED

Using generated 48 kHz stereo WAVs, the probe held delivery of a completed AES-GCM encryption immediately before the IndexedDB key write. It clicked **Clear all files** in the Lab, waited for the inline panel to disappear, then released the ciphertext. In both browsers, the non-extractable key's insertion and deletion committed for the same run ID. The key store and resume entry were empty, a fresh mono file advanced in the audio worklet, and standalone ABX opened at setup.

- **Replacement run in the same tab.** Begin a new inline run and answer a trial before releasing the abandoned seal. Only the abandoned key was retired. The new key and resume snapshot, including its answer, survived.
- **Independent tabs.** Clear the sealing run in tab B while tab A has two answers. A retained its key and resumed trial 3. Reverse the timing and clear an active pair in B while A is sealing. Only A retained a key and a resumable run.

## Volume or output-layout change between pages — NOT CLEARED

1. Start a 10-trial file-backed test in English at −18 dB. Click Begin and hold the completed encryption before the key write. Change LabSound’s volume to −40 dB using Settings, then release the seal.
2. Play X and answer “A” twice. Switch to Spanish. On the resume screen, restore −18 dB, reselect the same files and continue. Answer “B” for the remaining eight trials.
3. The worklet received linear gains of 0.01 and 0.12589254117941673 respectively. Each browser saved and exported the original ID, all ten answers, `status: completed`, `fixedVolume: true` and a numeric p-value. The randomized Chromium and Firefox runs returned p ≈ 0.999023 and p = 0.171875 to six decimal places.

Begin records the gain and channel count before awaiting the seal. On return it checks the component's lifetime and publishes the session. The volume listener starts in the trial phase. The gain change between those steps is lost. Continue later accepts the restored −18 dB because it matches the sealed metadata. See [Begin](../src/components/abx/AbxTest.tsx#L240), [the trial listener](../src/components/abx/AbxTest.tsx#L307) and [Continue](../src/components/abx/AbxTest.tsx#L218).

| Independent control after two answers | Chromium and Firefox |
| --- | --- |
| EN → ES, gain changed to −40 dB | Invalid, `reasonVolume` |
| Reported output changed from 2 channels to 1 or 6 | Invalid, `reasonDevice`, correct new channel count in JSON |
| Unchanged conditions, or −18 → −40 → −18 dB on the idle resume screen | Original run completed with both old answers and eight new ones |
| Inline Lab → standalone ABX, same files | Continued at trial 3 with unchanged gain. A gain mismatch produced `reasonVolume` |
| Standalone → Lab inline → standalone | Inline opened fresh setup. Returning before starting a new run retained standalone trial 3 |
| Authenticated legacy record with both condition fields absent | The actual `1152ec3` writer sealed a synthetic snapshot. The candidate authenticated it, offered Continue, then invalidated with `reasonVolume` |
| Only stored `meta.volumeDb` edited to match the new gain | Authentication failed on entry with `reasonResumeLost`. The key and resume entry were removed |

Invalid controls showed no score and exported null p-value and confidence interval. Layout tests controlled the browser's reported `maxChannelCount`. The host output was stereo. Gain measurements came from messages to the real audio worklet.

## Additional two-tab defect

In each browser, open a same-origin Lab tab with an opener while the original tab has an answered inline trial. Confirm that the new tab inherited the snapshot, import a pair and begin a new inline run. The original key existed before the second Begin and disappeared immediately afterward. Clear in the second tab removed its own run. The first tab still held its original snapshot, but navigating to standalone produced an invalid result. The second Begin discarded the inherited record and deleted the shared key before either tab clicked Clear. See [Begin](../src/components/abx/AbxTest.tsx#L245) and [key deletion](../src/lib/experiments/abx-resume.ts#L85).

## Library merge

The ABX chooser exposed all 14 eligible references. Both native mono Figaro stems were eligible ABX material. Xedone was excluded. With just the trumpet and flute stems in the manifest, Stereo Detective kept Start disabled. Adding the procedural synth clip enabled Start and loaded its FLAC. Direct predicate cases also covered missing and explicit reference grades, synthetic material, sweep tones, native mono with stereo playback metadata, and the stereo-scoring opt-out. Only synthetic audio was used.

## Validation

Astra merge `88e1186` took integration's versions of the conflicting files. All runs used a clean export of the candidate's build and test inputs under `build-cache/a11-f86ee5f`. It includes fix `8ea2db1` and library merge `c73074f`. Browser runs used `PW_PORT=47899 CI=1`, one worker and zero retries. Before each Firefox run, `timeout 5 pactl info` succeeded on the host. Probes and output remain local to the ignored export.

| Command in the candidate export | Result |
| --- | --- |
| `npm run build` | Passed. 76 pages, 340 assets, 58.12 MiB total, homepage JS 94.5 KiB gzip |
| `npx playwright test --workers=1 --retries=0 tests/e2e/site.spec.ts -g 'A7 release blockers'` | 14 passed, 7 failed (2.0m). All seven passed in Chromium and Firefox. All seven WebKit launches failed on missing host libraries, including ICU 74, AVIF and GStreamer. No WebKit assertion ran |
| `npx playwright test --config=a11-pw.ts --workers=1` | 26 passed, 2 failed (5.5m). Both failures were the mixed-gain scored run |
| `npx playwright test --config=a11-edge.ts --workers=1 --output=test-results-edge` | 4 passed, 2 failed (1.0m). Both failures were the opener-copy key loss |
| `node probes/predicates.mjs` | 10 predicate cases and 3 manifest checks passed |
| `npx vitest run --configLoader native --no-cache --maxWorkers 4 tests/unit/abx-resume.test.ts` | 1 file passed, 4 tests passed |
| Unit and reference suites, with the file selection below | 67 files passed. 652 tests passed, 1 skipped, 0 failed (75.51s) |

The skipped case decodes the real recording masters. Selecting the other three lines in that file kept the requested synthetic-audio scope.

```bash
mapfile -t unit_paths < <(rg --files tests/unit -g '*.test.ts' -g '!audio-samples.test.ts')
npx vitest run --configLoader native --no-cache --maxWorkers 4 "${unit_paths[@]}" \
  tests/unit/audio-samples.test.ts:37 tests/unit/audio-samples.test.ts:53 \
  tests/unit/audio-samples.test.ts:67 tests/reference
```

## HANDOFF

One of the two A9 P1s remains open on `f86ee5f`. Cover the transition from consent through the first answer with gain and output checks, then rerun the mixed-gain sequence above. Preserve the opener's ability to resume when a copied tab begins a different run. WebKit needs a host with its runtime libraries. The tracked audit deliverable is `audit/A11.md`. This review proposes no engine API or shared-contract change.
