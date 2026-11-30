# 13 — Research starting points and verification register

These links are starting points from the project brief and established public references, not a claim that their current contents, compatibility or latest versions were freshly verified for this archive. Agents must open current official sources, record access date/version, verify claims, expand peer-reviewed sources and document licensing for selected implementations. Cite relevant sources in both languages; do not reproduce copyrighted articles or standards. If documentation is unavailable, record the blocker and avoid unsupported claims.

## Browser and playback

- Web Audio specification: https://www.w3.org/TR/webaudio/
- Web Audio API: https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API
- AudioContext: https://developer.mozilla.org/en-US/docs/Web/API/AudioContext
- BaseAudioContext.decodeAudioData: https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData
- AudioContext.setSinkId: https://developer.mozilla.org/en-US/docs/Web/API/AudioContext/setSinkId
- AudioWorklet: https://developer.mozilla.org/en-US/docs/Web/API/AudioWorklet
- WebCodecs: https://www.w3.org/TR/webcodecs/
- WebUSB: https://developer.mozilla.org/en-US/docs/Web/API/WebUSB_API (do not assume USB audio exclusive access)
- miniaudio: https://miniaud.io/
- WASAPI exclusive mode: https://learn.microsoft.com/en-us/windows/win32/coreaudio/exclusive-mode-streams
- ALSA project: https://www.alsa-project.org/
- Apple Core Audio documentation: https://developer.apple.com/documentation/coreaudio

Verify browser/device support, exact sample-rate behavior, permissions, context output selection and resampling, interruption handling, supported sample representations and physical measurement limits. For native research verify OS API constraints, DoP/native DSD and security/licensing separately.

## Formats and DSP

- FLAC: https://xiph.org/flac/ and https://www.rfc-editor.org/rfc/rfc9639
- Opus: https://opus-codec.org/ and https://www.rfc-editor.org/rfc/rfc6716
- Vorbis: https://xiph.org/vorbis/
- FFmpeg licensing: https://ffmpeg.org/legal.html
- FFmpeg WASM: https://ffmpegwasm.netlify.app/
- WavPack: https://www.wavpack.com/
- Xiph digital audio education: https://xiph.org/video/vid2.shtml
- Chromaprint: https://acoustid.org/chromaprint
- Librosa alignment/DTW documentation: https://librosa.org/doc/latest/generated/librosa.sequence.dtw.html
- SciPy signal reference: https://docs.scipy.org/doc/scipy/reference/signal.html

Find authoritative specifications or implementation documentation for PCM/WAV/AIFF, ALAC, MP3, AAC, DSF/DFF, DSD rates, bit order, conversion, codec delay/padding, sample-rate conversion, filter design, STFT normalization, psychoacoustics and quantization/dither. Investigate small permissive codec and DSP libraries and exact license/build options. Verify all formulas and plotted units. Research compact CPU-based audio fingerprinting and calibrated classifiers; do not use external inference APIs.

## Listening standards and perception

- ITU-R BS.1770: https://www.itu.int/rec/R-REC-BS.1770/ (verify current revision and reference vectors)
- ITU-R BS.1116: https://www.itu.int/rec/R-REC-BS.1116/
- ITU-R BS.1534: https://www.itu.int/rec/R-REC-BS.1534/ (MUSHRA research, not automatically needed)
- EBU R128: https://tech.ebu.ch/loudness
- EBU SQAM: https://tech.ebu.ch/publications/sqam (check actual redistribution restrictions)
- WHO safe listening: https://www.who.int/activities/making-listening-safe
- NIST engineering statistics handbook: https://www.itl.nist.gov/div898/handbook/

Research double-blind ABX, exact binomial inference, effect size/intervals, multiple testing, auditory masking, frequency-dependent hearing, equal-loudness contours, temporal discrimination, loudness bias and safe listening. Clarify formal controlled lab standards vs browser home tests. No hearing diagnoses. Verify model perceptual scores and licensing before optional implementation.

## GPU, ML and static delivery

- WebGPU specification: https://www.w3.org/TR/webgpu/
- Three.js: https://threejs.org/docs/
- ONNX Runtime Web: https://onnxruntime.ai/docs/get-started/with-javascript/web.html
- scikit-learn: https://scikit-learn.org/stable/
- Astro: https://docs.astro.build/
- Cloudflare Workers limits: https://developers.cloudflare.com/workers/platform/limits/
- Cloudflare Static Assets: https://developers.cloudflare.com/workers/static-assets/
- Cloudflare Pages: https://developers.cloudflare.com/pages/
- WCAG 2.2: https://www.w3.org/TR/WCAG22/
- MDN cross-origin isolation: https://developer.mozilla.org/en-US/docs/Web/API/Window/crossOriginIsolated
- Apache-2.0: https://www.apache.org/licenses/LICENSE-2.0
- SPDX: https://spdx.dev/

Verify current static limits, pricing, cache/header config, WASM threading and fallbacks, GPU availability/device loss, ORT asset sizes, CPU training/export, locale routes, accessible alternatives and reproducible deployments. Build actual WASM sizes before committing. Research exact codec patent obligations separately.

## Creative references (study, do not copy)

https://www.apple.com/ · https://www.spotify.com/ · https://brilliant.org/ · https://pudding.cool/ · https://ciechanow.ski/ · https://ncase.me/ · https://musiclab.chromeexperiments.com/ · https://artsandculture.google.com/ · https://bruno-simon.com/ · https://www.awwwards.com/

Also study accessible interactive museums, motion typography, data visualization and creative coding. For each selected reference explain the transferable design principle, not which elements to copy. Review both languages and low-end devices.

## Research register fields

ID, question, source URL/title/version/date, exact finding in own words, confidence/limitations, alternatives considered, decision/ADR, verification command or test, assigned owner, date last checked. Mark open questions and link to release gates. No unsupported citations or assumed current model/Cloudflare/browser capability.
