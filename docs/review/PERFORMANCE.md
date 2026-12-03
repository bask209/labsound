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
