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
- **Finding P2:** the Wave Room has 515 ms of long-task time at 4× throttle (initial waveform and wavelength render on the main thread). Plan: defer the wavelength canvas until it is visible, and move the analytic sum to a precomputed table. Fourier (207 ms) and Lossy (183 ms) are acceptable but are candidates for the W2b worker pipeline.
- Audio payloads (FLAC masters of 1–2.6 MiB) load only on demand, never on page load (verified by the network audit tests).
- WebGPU vs CPU compute benchmarks: **MISSING** (GPU compute not implemented; WP for Sol).
