# Performance (review 2026-11-30)

Method: `scripts/perf.mjs`. Chromium, 390×844 @2x, **4× CPU throttle**, 150 ms latency / 1.6 Mbit/s down, cold cache, local preview server **without compression** (so the transfer figures are upper bounds; Cloudflare serves brotli/gzip, and the homepage JS is 60 KiB gzip per the build budget audit). Raw output: `evidence/perf-constrained.txt`.

| Route | LCP ms | CLS | Long-task excess ms | JS KiB | Total KiB |
|---|---|---|---|---|---|
| /en | 994 | 0.000 | 22 | 164 | 421 |
| /es/museo/ondas | 764 | 0.000 | **515** | 189 | 401 |
| /en/museum/fourier | 774 | 0.000 | 207 | 193 | 424 |
| /en/museum/frequency | 480 | 0.004 | 0 | 0 (island hydrates on visibility) | 101 |
| /es/museo/con-perdida | 781 | 0.017 | 183 | 175 | 353 |
| /en/challenges/abx | 751 | 0.000 | 0 | 211 | 546 |
| /en/lab | 760 | 0.001 | 0 | 246 | 579 |
| /es/guias/flac-vs-mp3 | 848 | 0.000 | 5 | 5 | 174 |

Assessment
- LCP under 1 s and CLS under 0.02 on every route measured, under throttling: **PASS** against the spec's budget (LCP < 2.5 s, CLS < 0.1) for these conditions. Real-device field data: **UNVERIFIED** (no RUM, by design).
- **Finding P2 (fixed):** 515 ms of long tasks in the Wave Room were the inline-glossary matcher (one RegExp per term per text node, 226 ms of self time at 4× throttle). Now one precompiled pattern run at idle time; it no longer appears in the profile.
- Audio payloads (FLAC masters of 1–2.6 MiB) load only on demand, never on page load (verified by the network audit tests).

## WebGPU spectrogram display

Audio Lab and Frequency Universe send display STFTs to the analysis worker. Auto starts on CPU and allows WebGPU pixels when the job meets the provisional threshold of 2²⁰ work units (`frames × FFT size × log₂(FFT size)`), memory admission succeeds, and the hardware device passes the CPU parity probe. Each worker verifies its device using a small complex FFT, an STFT frame and a signed alignment lag. Software adapters, including SwiftShader, are refused before device creation. Changing the selection or processing preference cancels outstanding display work. Device loss falls back to CPU and permits one re-probe on a later eligible request. The Audio Quality Center reports the backend and its evidence and offers Auto and CPU only. [WebGPU parity protocol](../science/gpu.md)

Cursor values and spectrum slices use CPU results. Audio Lab measurements, exports, alignment and ABX gain stay on the CPU path. The analysis client checks the existing memory budget before cloning a display job, and the worker checks it before computation.

## Visitor diagnostic and hardware validation

Open the GPU diagnostic from the Audio Quality Center, or use `/en/audio-quality/gpu-diagnostic` or `/es/calidad-de-audio/diagnostico-gpu`. The diagnostic runs on demand, plays a bundled clip through the playback engine, and reports engine underruns under compute load. It compares FFTs from 1,024 to 65,536 points and checks STFT and lag parity. It reports five-run warm medians for FFT, STFT and lag. At 32,768 and 65,536 points the GPU measurement includes batched 16,384-point GPU transforms and their CPU merge. The memory check tries up to four allocations from 1 to 8 MiB within the device and tab budgets. Device recovery is tested by destroying the diagnostic device and checking for CPU fallback and a freshly verified device. The JSON report stays local unless the visitor chooses to share it. It records only the coarse adapter class and limit verdict.

1. **Owner, run the diagnostic on the RTX 5080.** Build with `npm run build`, start `node scripts/serve.mjs 47897`, and open the English or Spanish diagnostic on `http://127.0.0.1:47897` in Chromium with hardware acceleration enabled. Select **Run GPU diagnostic** and keep the tab in the foreground with audio audible until it completes.
2. Download the JSON and share it voluntarily for review. Record the browser version, OS and GPU driver version alongside the report so the run can be reproduced. Review the shader and parity results, simulated loss and recovery, playback underruns, and the reported medians.
3. Measure worker throughput on the same RTX 5080 with `LABSOUND_GPU_HARDWARE=1 node scripts/bench-gpu.mjs`. Use those results to evaluate the provisional threshold. Hardware parity, playback under GPU load and the CPU/GPU crossover are pending that run.

## Native-rate ALAC and WavPack imports

| Format | Lab decoder and validated inputs | Integrity evidence |
|---|---|---|
| ALAC in unfragmented M4A | TypeScript, 16-bit mono at 44.1 kHz, 24-bit stereo at 48 and 96 kHz. Compressed and raw packets. | Exact signed PCM hashes against FFmpeg 7.0.2. ALAC packets carry no PCM checksum. |
| WavPack v4 bitstream | TypeScript, 16-bit mono/stereo at 44.1, 48 and 176.4 kHz, packed 24-bit stereo at 96 kHz and 32-bit stereo at 48 and 96 kHz. | Per-block PCM CRC, extra-bit CRC where present, and exact signed PCM hashes against FFmpeg 7.0.2. |

Both decoders run in the Lab’s existing analysis worker and share its memory admission path. WavPack hybrid, float, DSD and multichannel modes are refused. ALAC with multiple audio tracks, fragmented MP4, multichannel packets or unsupported predictor/cookie modes is refused. This import feature adds no encoder. Tests cover short files up to 4,353 frames. FFmpeg’s WavPack encoder stores the 24-bit input in a 32-bit container with eight zero low bits, so the descriptor records 32 bits and the hash matches FFmpeg’s `s32le` output. The packed 24-bit fixture was encoded using WavPack 5.4.0 and verified using FFmpeg’s `s24le` output.

The installed Chromium 159.0.8154.6 and Firefox 159.0 both returned `EncodingError` from `OfflineAudioContext.decodeAudioData()` on the ALAC 16-bit/44.1 kHz and 24-bit/96 kHz fixtures and the FFmpeg WavPack 16-, 24-input, and 32-bit fixtures. The Playwright probe records each installed engine’s version and result. WebKit is covered by the cross-browser CI project and could not launch locally because host libraries are missing. These results apply to the tested Linux browser builds.

Fixtures and reference hashes are in `fixtures/media/native-lossless/`. The TypeScript implementations use the published [ALAC sources and format notes](https://github.com/macosforge/alac), [ALAC bitstream description](https://wiki.multimedia.cx/index.php/Apple_Lossless_Audio_Coding) and [WavPack file format](https://www.wavpack.com/WavPack.pdf) as format references. The implementations contain no imported codec source or binary.

## Digital null at the browser destination

The Playwright test sends signed 24-bit stereo PCM through `PlaybackEngine` and its production AudioWorklet into a pass-through capture worklet immediately before the 48 kHz `AudioDestinationNode`. Each result compares 11,776 frames per channel after the start ramp. The reference uses signed 24-bit codes divided by 2²³, the requested user gain, the 240-frame linear crossfade from ADR-004, and exact source indices at loop wraps. For resampling, the reference evaluates the generating tones directly at 48 kHz and compares away from the edges, so the residual includes source quantization and filter error.

| Digital case | Chromium 159 peak / RMS dBFS | Firefox 159 peak / RMS dBFS |
|---|---:|---:|
| Pure mode, 0 dB | −∞ / −∞ | −∞ / −∞ |
| User volume changes from 0 to −9 dB | −162.56 / −174.34 | −162.56 / −174.84 |
| A→B sample-synchronous crossfade | −156.57 / −187.11 | −156.94 / −186.63 |
| Loop wraps | −∞ / −∞ | −∞ / −∞ |
| 44.1 → 48 kHz | −133.70 / −143.37 | −133.70 / −143.37 |

Both engines reported zero worklet underruns in these captures. The volume and switch residuals are within Float32 rounding. The loop residual measures source-index continuity across wraps with no smoothing applied. The capture observes digital browser samples before output routing. The OS mixer, analog signal and physical DAC output require independent measurement. [Raw null-test evidence](evidence/null-tests.json)

## Playback continuity under concurrent work

Playwright played the library’s 48 kHz `piano-nocturne` through `ClipPlayer` and the shared engine. While playback ran, the production workers encoded MP3 and then Opus, ran provenance inference, computed a 32 s spectrogram (4,096-point FFT, 256-frame hop, 6,001 time bins), and imported a 90 s stereo WAV (17,280,044 bytes). The test dragged the global-volume and clip-seek controls and orbited the Frequency Universe spectrogram when its 3D renderer was available. The window below is from worker dispatch through completion, with a minimum observation time of 1.8 s. The longest gap measures delivery of state reports to the page.

| Local Linux headless browser | Window / concurrent job overlap | Underruns | Position reports / regressions | Longest report gap | Main-thread long tasks | 3D frames | Encoded bytes MP3 / Opus |
|---|---:|---:|---:|---:|---:|---:|---:|
| Chromium 159.0.8154.6 | 1,800 ms / 116 ms | 0 | 57 / 0 | 42.8 ms | 0 | 108 (WebGL 2) | 192,768 / 193,580 |
| Firefox 159.0 | 1,874 ms / 122 ms | 0 | 61 / 0 | 43 ms | Unavailable | Unavailable | 192,768 / 262,545 |

Both runs observed the intended forward seek. The overlap is the intersection of the four dispatched worker job intervals. MP3 and Opus run in succession on the encoder path. Moving provenance and on-demand spectrogram calculation into analysis workers removes synchronous compute from those views’ interaction handlers. The seek thumb now follows the drag until release while playback positions keep updating. Firefox did not expose Long Tasks entries or a usable 3D renderer on this host. The WebKit site project runs the scenario in CI. Playwright attaches the full measurements as `playback-continuity.json`.

## Room 3D browser gate (2026-12-04)

On the CPU-only review host, Chromium created one WebGL 2 context and then lost it during rendering. A standalone 16 × 16 canvas with one point shader reproduced the failure without Three.js or room markup. `strace` recorded `mprotect(PROT_READ | PROT_EXEC) = -1 EACCES` on `/memfd:swiftshader_jit`, followed by `SIGSEGV` in `libvk_swiftshader.so`. SELinux is enforcing with `selinuxuser_execmod` disabled. An independent mapping probe got `EACCES` after writing to a private memfd mapping, while an untouched memfd mapping and a written anonymous mapping accepted the same permission change.

The interactive tests require a successful one-pixel shader draw. The standard Chromium gate waits for the context-loss event before skipping on this host. The Mesa CPU Vulkan and virtual Wayland runs exercise the interactive assertions. A separate test covers context loss, the Spanish 2D notice, restoration on the original canvas and disposal on switch to 2D. [Spatial tests](../../tests/e2e/spatial.spec.ts)

The Mesa verification selected the Lavapipe ICD with `VK_DRIVER_FILES=/usr/share/vulkan/icd.d/lvp_icd.x86_64.json` and used Chromium's `--use-gl=angle --use-angle=vulkan --use-vulkan=native --ignore-gpu-blocklist` flags. All seven spatial checks passed, including the Chromium axe scan after picking in each 3D view. The four opt-in evidence checks were skipped in this run.

The standard headless gate ran against a fresh static build after merging `integration` at `4ae1a9a`. The server was isolated to loopback, and Firefox used a virtual PipeWire audio sink.

| Command | Passed | Failed | Skipped | Flaky |
|---|---:|---:|---:|---:|
| `PW_PORT=47895 CI=1 npx playwright test --project=chromium` | 198 | 0 | 14 | 1 |
| `PW_PORT=47895 CI=1 npx playwright test --project=firefox-site` | 118 | 0 | 8 | 1 |

Both commands exited 0. Chromium's Phase 3 audio continuity test hit the five-second wait for the Frequency Universe canvas on its first attempt. The retry passed with zero underruns. In Firefox, Guess the Codec timed out waiting for the opening prompt and passed on retry.

Isolated Firefox tests reproduced a content-process crash during axe on the Fourier and DSD fallbacks. The diagnostic reruns still crashed after removing canvases, SVGs or details elements. The unmodified rooms had 11 and 3 table rows respectively. In an isolated Fourier run, `expect(notice).toBeVisible()` followed by axe reproduced the crash, and `notice.waitFor({ state: 'visible' })` followed by axe returned zero violations. The three fallback tests passed with the locator wait and one single-document scan of every tagged WCAG rule. The headed DSD view also passed after waiting for the visible, ready viewport with a locator and auditing before the keyboard and pointer assertions. Chromium uses the default axe runner. [Spatial tests](../../tests/e2e/spatial.spec.ts)

The 390 px viewport captures show page content through the navigation after scrolling. The sticky header mixes the wall color at 86% with transparency and applies a backdrop blur. [Viewport capture](../evidence/shots/3d/fourier-es-390.jpg) · [Header style](../../src/styles/shell.css#L2-L4)

## Room 3D playback (2026-12-04)

The [Playwright timing tests](../../tests/e2e/spatial.spec.ts) sampled `requestAnimationFrame` intervals in Firefox on a 1440 × 900 virtual Wayland display with Mesa software WebGL, four CPU cores, one test worker and a virtual PipeWire audio sink. The Fourier and Stereo windows followed the shared transport for three seconds each. The DSD test continuously orbited the landscape for 1.25 seconds while the converted fixture played. All three received advancing position reports from the audio worklet and reported zero underruns.

| Room | Frame intervals | p50 (ms) | p95 (ms) | Max (ms) | Engine position updates | Underruns |
|---|---:|---:|---:|---:|---:|---:|
| Fourier Factory | 179 | 17.0 | 28.0 | 45.0 | 87 | 0 |
| DSD World | 52 | 22.0 | 44.0 | 50.0 | 36 | 0 |
| Stereo Space | 145 | 19.0 | 46.0 | 67.0 | 82 | 0 |

The intervals include browser scheduling and compositing. Hardware frame time and physical audio-device continuity remain unverified.

After building, use a WebGL-capable Firefox display for the screenshot capture and an active audio sink for playback timing. The screenshot test writes the three scenes at 1440 × 900 and 390 × 844 in English and Spanish.

```sh
PW_HEADED_3D=1 CI=1 PW_PORT=47899 SPATIAL_EVIDENCE=1 npx playwright test --project=firefox-site -g 'screenshots at 1440 and 390 px' --workers=1
PW_HEADED_3D=1 CI=1 PW_PORT=47899 SPATIAL_TIMING=1 npx playwright test --project=firefox-site -g '3D scenes.*playback frame timing' --workers=1
```
