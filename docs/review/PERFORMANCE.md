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
- WebGPU vs CPU compute benchmarks: **MISSING** (GPU compute not implemented; WP for Sol).

## Room 3D playback (2026-12-03)

The [Playwright timing tests](../../tests/e2e/spatial.spec.ts) sampled `requestAnimationFrame` intervals in Firefox on a 1440 × 900 virtual Wayland display with Mesa software WebGL, four CPU cores, one test worker and a virtual PipeWire audio sink. The Fourier and Stereo windows followed the shared transport for three seconds each. The DSD test continuously orbited the landscape for 1.25 seconds while the converted fixture played. All three received advancing position reports from the audio worklet and reported zero underruns.

| Room | Frame intervals | p50 (ms) | p95 (ms) | Max (ms) | Engine position updates | Underruns |
|---|---:|---:|---:|---:|---:|---:|
| Fourier Factory | 165 | 18.0 | 36.0 | 50.0 | 86 | 0 |
| DSD World | 51 | 23.0 | 34.0 | 51.0 | 35 | 0 |
| Stereo Space | 136 | 21.0 | 50.0 | 57.0 | 81 | 0 |

The intervals include browser scheduling and compositing. Hardware frame time and physical audio-device continuity remain unverified.

After building, run the measurement with a WebGL-capable Firefox display and an active audio sink.

```sh
PW_HEADED_3D=1 CI=1 PW_PORT=47899 SPATIAL_TIMING=1 npx playwright test --project=firefox-site -g '3D scenes.*playback frame timing' --workers=1
```
