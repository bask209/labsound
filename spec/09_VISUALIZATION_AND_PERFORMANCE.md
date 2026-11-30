# 09 — Visualization, WebGPU and performance

## Rendering architecture

Three.js WebGPURenderer preferred for creative/3D scenes; investigate version-specific TSL/WGSL, renderer fallback and browser support. Do not conflate renderer WebGL fallback with custom WebGPU compute fallback. Implement independent CPU/WASM reference compute and accessible Canvas/SVG/HTML 2D views. Feature detect secure context, navigator.gpu, adapter/device, limits, format support and errors; handle device loss and retry/fallback. Do not block entry on GPU availability. Use capability-aware scene quality and graceful progressive loading. Real audio-derived visuals use actual computed buffers, not generated 'spectrogram-looking' textures. Artistic scenes clearly labeled as interpretations.

Reusable components: time/frequency/magnitude coordinates, axis and unit overlays, picking, cursor/selection, camera orbit/zoom/reset, shared chart range, accessible alternative values, annotation, tiles/LOD, surface mesh and textures, instanced points, phase vectors, adaptive resolution, resource disposal, resize and context loss. Link every visualization to one shared transport/selection state. Avoid confusing 3D perspective with quantitative interpretation; 2D is default for precise comparisons, 3D immersive mode available prominently. Enable user controls for frequency range, log/linear axes, dB range, FFT/window/hop and zoom; preserve physical units and declare DC handling on log scales. For paired graphs use identical range and normalization, no independent autoscale that exaggerates differences. Prefer perceptually ordered accessible color maps with legends and non-color cues.

## DSP compute conventions

Specify FFT normalization, window coherent gain vs noise gain, magnitude vs power, dB reference, one-sided spectrum conventions, DC/Nyquist treatment, time center, STFT padding, bin units, sample-rate and channel treatment. Distinguish amplitude dBFS, power dB and PSD; define log floor for zeros. Quantitative data may use higher precision CPU; GPU float32 paths must be tested against reference with documented tolerance, never claim exact equality without evidence. For difference spectrum distinguish subtracting spectra from analyzing a time-domain residual. Batch GPU FFT/correlation only when speed/resource tests justify. For small clips WASM may be faster. Cache tiles and reuse calculations across views. Exports retain method metadata.

## Resource management

Workers for decoding, resampling, analysis, ML and expensive computations; worklet for audio real-time. Avoid duplicate large buffers. Estimate memory before decode: duration * native sample rate * channels * bytes/sample plus workspace and derivatives; DSD expansion can be much larger. Use streamed/chunked reads, bounded windows, multi-resolution waveforms, STFT tiles, memory LRU and cancellation. Use transferable buffers where safe; SharedArrayBuffer only with cross-origin isolation and a fallback. Never allocate unbounded from file headers. Set limits based on capability and test evidence; explain unsupported long files and offer a selected interval. Clean up workers, GPU textures, listeners, object URLs and temporary OPFS data. Stop rendering offscreen and reduce FPS on battery/low capability; audio takes priority over visual smoothness. Respect reduced-motion; no mandatory 3D navigation. Handle page visibility, background audio policy, errors and GPU loss.

## Initial performance budgets (proposed, verify)

- Initial compressed JS <=200 KB target for homepage; no audio engine/ML/Three.js bundle unless needed. If target missed, report exact bytes and rationale, not adjust silently.
- Each static asset strictly within verified Cloudflare cap (historical 25 MiB); target codec module <=15 MiB, each model <=5 MiB, DSP <=3 MiB and clip <=10 MiB. Measure compressed transfer separately from uncompressed asset cap; these are targets not guarantees.
- Target 60 FPS on capable devices and adaptive 30 FPS/lower on constrained clients. No measured claim from headless software rendering. Track frame times and memory, not only average FPS.
- LCP <=2.5 s, INP <=200 ms, CLS <=0.1 as user-facing targets under documented representative tests; distinguish lab proxies from field metrics. No external analytics required.
- Audio continuity: instrument underruns while switching tracks, rendering complex scenes and running inference. No unexpected dropouts in supported test conditions; explicitly report browser/device limitations.
- Responsiveness: show progress within one interaction, support cancel, don't block main thread for decoding/training/inference; measure long tasks. Avoid fixed aggressive concurrency on mobile.

## Test matrix

CPU-only Linux headless Chromium with software rendering as applicable; Firefox and WebKit where available; WebGPU-disabled browser; reduced motion; low-memory and slow-network emulation; EN/ES and both themes. Real Windows/macOS/Linux/Android/iOS/iPad and external DAC tests require representative client devices and owner/volunteer approval. Record untested as such. Benchmark actual compiled assets, CPU reference vs GPU results, frame times, memory before/after repeated file import and navigation, audio underruns, device-loss fallback and worker cancellation. Test visual regression screenshots in both languages and accessible 2D interactions. Do not pretend emulated mobile viewport proves physical mobile GPU/audio performance.
