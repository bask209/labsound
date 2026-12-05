# Release readiness (review 2026-11-30)

## State
- **Production (`main` → labsound.org):** the pre-review release. Contains the room-colour regression (S-2), the wrong noise-offset formula (S-1), and the Cloudflare analytics injection (P0-1, account setting).
- **`integration` (draft PR #1):** all review work. CI green on GitHub: 299 unit/reference tests; Chromium full e2e (incl. 44 axe WCAG 2.2 AA scans, privacy network audits, overflow sweep at 390/768 px, ABX resume across locales); Firefox + WebKit cross-browser evidence suite (114 Playwright tests in CI).
- **Merging PR #1 deploys to labsound.org automatically** (Deploy workflow runs after CI on `main`). This requires the owner's explicit approval.

## Ready to ship from `integration` (verified)
Linked spectrogram transport; ABX resume across language switch; identical-signal ABX null test; Audio Lab workflows A/C with interval selection, linked views and exports; per-room identities; method cards in all 7 live rooms; inline glossary; 3 new casual games (4 total); equipment profiles with storage migration; global settings; homepage Wave/Samples/Spectrum views; 3 bilingual guides with measured data and JSON-LD; scientific corrections S-1, S-5, S-6, S-8, S-9.

## Not ready / not claimed
Digital Microscope, Lossless, Stereo, DSD, Mastering rooms (Sol engine work pending); browser-side encoding (Workflow B); ML; provenance analyzer; GPU compute; worker pipeline; ALAC/WavPack/DSD formats; Firefox MP3 timing fix (S-10); real-recording sample library; independent Astra audit (scheduled; Codex usage limit until 19:15).

## Owner actions
1. **P0-1 Disable Cloudflare Web Analytics injection** (privacy promise): Cloudflare dashboard → *Analytics & Logs → Web Analytics* → find labsound.org → *Manage site* → disable / remove automatic setup (or *Rules → Settings → Real User Monitoring* off for the zone, depending on dashboard version). Verify afterwards:  
   `curl -s -A "Mozilla/5.0 Chrome/140" https://labsound.org/en | grep -c cloudflareinsights` → must print `0`.
2. **Approve or decline merging PR #1** (public deploy).
3. Optional: provide a real DAC / device session for the hardware procedure below.

## Rollback
- Every deploy is a Cloudflare Workers version: `npx wrangler deployments list` then `npx wrangler rollback <version-id>` (token in `~/.cloudflare-labsound-token`).
- Or revert the merge commit on `main`; CI redeploys the previous tree.

## Hardware validation procedure (owner, ~45 min, needs a USB DAC and wired headphones; optional loopback-capable interface)
LabSound cannot verify the physical output path; these steps produce evidence that software tests cannot.
1. **Route check:** Audio Quality → *Check my audio path*. Record context sample rate, base/output latency, whether output-device selection is offered. Screenshot.
2. **OS path:** set the OS output format to 48 kHz (sample files are 48 kHz), disable enhancements/spatial audio. Record OS + version, DAC model.
3. **Level safety:** Settings → starting volume −30 dB; play Waves → *Hear A* at 440 Hz; raise the OS volume to a comfortable level only.
4. **Switch transparency (null):** Blind ABX → recording *Sweep and tones*, version B *FLAC again (null test)*, 20 trials. Expected ≈ 50 %. Any clear above-chance result means a non-audio cue; report it.
5. **Codec ABX:** same with *Castanets* and *MP3 128*; then *MP3 320*. Record results under a saved setup profile (My Results).
6. **Loopback (if the interface can record its own output digitally):** record LabSound playing the FLAC master of *Sweep and tones* with the app's starting volume at −18 dB (the expected gain); compare the recording to the master in the Audio Lab (workflow C). Expected: lag-aligned residual consistent with −18 dB gain and the OS mixer; any resampling shows as a band-limited residual. This is the only way to approach a "bit-transparency" statement, and even then only for that OS/device configuration.
7. Export My Results JSON and the Audio Lab JSON, and attach to an issue.

## Release decision
Recommended: approve PR #1 after Astra's audit report is reviewed (expected after 19:15), because it fixes live scientific and visual defects (S-1, S-2). The new features are additive and each is covered by e2e tests.
