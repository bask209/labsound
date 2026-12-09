# Owner hardware tests, 2026-12-09

Two Claude Code sessions ran on the owner's Windows machines over Remote Control, coordinated by Opus (session labsound-ad). Both were read-only: nothing was committed, pushed or deployed. They used synthetic audio and the app's built-in samples only. No human listening was done, because the owner chose no human steps.

## Machines
| | Laptop | Desktop |
|---|---|---|
| OS | Windows 11 Home 26300 | Windows 11 Pro 26300 |
| CPU / RAM | Intel Core Ultra 5 226V / 15.5 GB | AMD Ryzen 7 9800X3D / 31.1 GB |
| GPU | Intel Arc 130V iGPU (Xe2-LPG), driver 32.0.101.9150 | NVIDIA GeForce RTX 5080 16 GB (Blackwell), driver 616.56 |
| Browsers | Chrome 158, Edge 158, Firefox 161 (stock), Playwright Firefox 159 / WebKit (Windows port) | Chrome 158, Edge 158, Firefox 157 |
| Revision | integration b41f7ae | integration 9e5595a |

## Results
- **Real-GPU WebGPU:** verified in Chrome and Edge on both GPUs, and in Firefox 159 on the iGPU.
  - FFT parity is 1.2–1.7e-7, STFT strong-bin error 1.05e-5, and the lag is exact.
  - A simulated device loss falls back to the CPU and re-verifies on recovery.
  - Playback had 0 underruns, and the memory probe passed at 1–8 MiB.
- **Real-GPU e2e:**
  - Arc 130V: 17/17 pass (gpu.spec and spatial.spec, LABSOUND_GPU_HARDWARE=1).
  - RTX 5080: 19/19 pass (gpu.spec, gpu-diagnostic.spec and spatial.spec).
  - 3D rooms: 60 fps at 1440 and 390 px on the iGPU, and no hitches on the RTX 5080. Headless timing there is clock-bound.
- **Lab correctness:**
  - A sweep pair delayed 480 samples at −6.02 dB is recovered exactly, with residual −84.3 dB.
  - The CPU and GPU display paths agree: spectrogram images within 1/255, CSV byte-identical, and JSON equal apart from timestamps and IDs.
- **Privacy:**
  - The route sweep covered 79 routes × 2 widths × 2 themes in Chrome and Firefox, plus six journeys. Every request was a same-origin GET, with no WebSocket connections.
  - No filename or hash appeared in any URL.
  - The CSP is enforced, and allows Cloudflare Insights only on public pages (ADR-007).
- **Journeys and layout:**
  - No horizontal scroll or clipped text on any route or width.
  - Focus is visible at every keyboard stop.
  - ABX: the score equals the revealed trial table and the export, and p and CI match exact values. Resume, the two-tab lock and Delete all with a run open in another tab all work.

## Findings and disposition
| Finding | Severity | Disposition |
|---|---|---|
| Firefox on Arc 130V: GPU jobs take about 100 ms, and Auto drew the first Lab spectrogram in 6.5–8.5 s vs 3.6–4.1 s on the CPU | P2 | Fixed (f7be205). Auto stays on the CPU when the GPU is more than 1.5 × CPU + 20 ms on a display-sized STFT. The RTX 5080 keeps the GPU (3.2 vs 2.3 ms). |
| Native Windows build and tests: CRLF, plus backslash paths in the notices inventory and the A14 route sweep. The notices script dropped the LAME LGPL section on Windows. | P3 | Fixed (e0f4916, 9e5595a). On the RTX 5080 machine the build and `npm run notices` are now clean. |
| Lab lag shown unsigned | P3 | Fixed (f7be205). It now reads "#2 starts N samples later/earlier than #1". |
| Light theme: `.error` inside a dark `.room-section` has 3.53:1 contrast (WCAG 1.4.3) | P2 | Open; post-release. |
| CSP blocks SSR inline `style` attributes on the model cards and My Results. Only console errors; the styles apply after hydration. | P3 | Open |
| Stereo room: with mono on at hard right, correlation reads 1.00 beside a −6.0 dB fold-down (the two readouts may describe pre- and post-mono signals) | P3, inferred | Open; check the wording. |
| No Web Audio: the message shows, but an unhandled rejection E_NO_AUDIO_CONTEXT is logged | P3 | Open |
| `scripts/serve.mjs` returns 404 for `/` and `/en/` on Windows | P3, dev tooling | Open |
| `tests/unit/notices.test.ts:133/:140` assert forward-slash paths (Windows) | P3, tests | Open |
| `SPATIAL_EVIDENCE=1` overwrites tracked JPEGs in docs/evidence/shots/3d/ | P3, tests | Open |
| WebKit (Windows port) has no Web Audio, and WebKitGTK refuses Opus encoding | Environment | Not Safari evidence. Safari is untested. |
| Production today: the edge injects the Insights beacon on every page and the CSP blocks it everywhere | Note | Verify after the deploy that the beacon loads only on public pages. |

## Not tested
- Listening: glitches, level safety, and whether Stop all actually silences.
- Bluetooth output, 44.1 kHz output, sleep/wake.
- Real touch, a real phone, Safari, stock Firefox automation.
- FFmpeg reference unit tests on Windows (FFmpeg absent; CI covers them).
- Pre-existing LiveKernelEvent 141/1d4 entries on the laptop predate the run, and no new ones occurred.
