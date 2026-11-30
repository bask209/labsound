# 05 — Interactive museum: full curriculum

Every exhibition below must have EN/ES parity, its own visual identity, accessible 2D path, an intuitive opening question, real manipulation, real feedback, Explore/Understand/Investigate explanations, reproducible technical details, citations, reset, and connections to related rooms. Teach by interaction before exposition. Distinguish illustrative simulations from measured data. Audio is opt-in at conservative starting levels. Each scene has cleanup, fallback, error and loading states. The visitor never needs to complete rooms in order.

## E01 — The Wave Room / Sala de ondas

Question: What is sound made of? Build live sine and other band-limited waveforms with frequency, amplitude, phase, superposition, beats, interference, standing waves. Provide separate and combined waves, time axes, optional 3D field illustration with assumptions, safe synthesized audio and presets. Explore wavelength only with stated propagation speed; distinguish pressure field illustration from electrical amplitude. Expert controls: phase radians/degrees, frequency ratios, amplitude references, equations, sampling. Test phase cancellation, beats and additive consistency.

## E02 — Fourier Factory / Fábrica de Fourier

Question: Can you create a complex sound using simple waves? Manipulate amplitudes and phases of harmonics, watch rotating phasors/epicycles assemble the waveform, synchronized spectrum and audible synthesis. Include sine, square, triangle and sawtooth series, correct coefficients/phases and band-limited synthesis. Show convergence/Gibbs, time vs frequency, DFT/FFT, window leakage, FFT size vs frequency/time resolution. Expert mode exposes complex coefficients, normalization, window choice and raw data. Test bin-centered sine, off-bin leakage, known Fourier coefficients and inverse reconstruction. Keep animations explanatory rather than decorative.

## E03 — Frequency Universe / Universo de frecuencias

Question: What does a song look like? Navigate a real STFT landscape: X=time, Y=frequency, Z=magnitude and color mapped to shared dB scale. Rotate, zoom, reset, seek, select time/frequency, switch linear/log frequency (handle DC separately), filter/isolate a band explicitly, compare overlays and differences, indicate nominal hearing range with caveats. Provide synchronized 2D heatmap and spectrum slice, annotated onsets/transients. Use real audio from licensed fixtures or user files. Expert FFT/window/hop, sample-rate and units settings; show uncertainty and resolution. Tests: known time/frequency impulse/chirp/multitone, correct peak bins, shared cursor, graph cross-selection.

## E04 — Digital Microscope / Microscopio digital

Question: How can a finite sequence represent a continuous sound? Zoom from song to sample level; show original analytic signal, sampling instants, quantized values, reconstruction, error, aliasing and anti-alias filtering. Controls: signal frequency, sample rate, bit depth, phase, dither, reconstruction options. Explain Nyquist and band limitation, not a simplistic staircase reconstruction. Demonstrate quantization and triangular dither with repeatable seed and spectra; show error distribution. Expert: integer mapping, rounding, clipping and noise assumptions. Test known alias frequencies, exact quantization, reconstruction and dither statistics.

## E05 — Lossless Compression / Compresión sin pérdida

Question: How can a smaller file retain every sample? Animate prediction, residual coding, reversible representation and entropy; distinguish educational toy coder from actual codec. Encode and decode real PCM to FLAC when available, verify integer sample equality/hash with matching channel and rate; show actual size ratio, duration and codec settings. Compare FLAC levels without suggesting sound-quality changes. Explain container/codec and metadata vs sample integrity. Test extreme integer values, mono/stereo and supported bit depths, corruption detection and round trips.

## E06 — Lossy Compression / Compresión con pérdida

Question: What changes when music is compressed, and can you hear it? Compare one verified lossless master encoded to real MP3/AAC/Opus/Vorbis presets. Show common-scale waveform/spectrum/spectrogram, residual computed after defensible alignment, file-size reduction, stereo differences and artifact annotations. Include masking demonstration, transform coding and bit allocation, pre-echo, temporal and spectral artifacts. Any educational masking curve must be labeled model-dependent, not actual encoder internals unless exposed. Provide original/decoded/residual playback, explicit residual gain, safe limits and warning that amplified residual audibility does not prove audibility in context. Send selected clip to blind mode without visual clues. Expert settings include codec/version/rate mode, STFT parameters and export. Test actual codec round trip, delay compensation and residual arithmetic.

## E07 — DSD World / Mundo DSD

Question: How does a one-bit stream encode amplitude? Show actual DSF/DFF bitstream segments, bit order and channel layout, pulse density over intervals, real or labeled pedagogical delta-sigma modulator, noise-shaping spectra before/after filtering, decimation to PCM and time-frequency zoom. Compare DSD64/128/256/512 (2.8224/5.6448/11.2896/22.5792 MHz for standard 44.1 kHz-family DSD) with PCM at 44.1/48/96/192 kHz and 16/24-bit. Distinguish representation, sample rate, usable bandwidth, quantization noise and file containers; no claim DSD inherently superior. Explain DoP vs native DSD; browser playback is filtered PCM conversion, never raw ultrasonic bitstream output. Include chunked native-bitstream analysis, bit order/endian tests, known density patterns, decimation reference tests, output DC/alias/noise checks. DSD encoding is optional if unvalidated; mark exact formats/rates supported. Don't silently simulate a DSD file as actual decoded data.

## E08 — Loudness Illusion / Ilusión de sonoridad

Question: Does louder sound better? Randomize which of two identical clips has a small controlled gain difference, ask preference, reveal levels, then repeat with matched gain. Show LUFS, dBFS, RMS, true peak, crest factor and dynamics with contextual units. Explain difference from acoustic dB SPL and frequency-dependent perception; no uncalibrated SPL claim. Expert: K-weighting, gating, integration windows, peak oversampling and constant attenuation. Validate gain differences, clipping headroom and loudness fixtures. Any preference finding is individual, not population research.

## E09 — Human Perception / Percepción humana

Question: What can you hear in this setup? Interactive safe examples of masking, pitch discrimination, temporal gaps, stereo localization and frequency audibility; optional short adaptive practice with clear parameters, not clinical tests. Frequency threshold is influenced by DAC, transducers, environment and user; no hearing age, diagnosis, or calibrated audiogram. No ultrasonic playback, no instruction to turn up volume to find a threshold. Explain approximate 20 Hz–20 kHz range and variability; no sharp universal boundary. Expert: psychometric procedures, masking estimates, threshold uncertainty. Record equipment and conditions locally. Validate safe digital levels, immediate stop and no autoplay.

## E10 — Stereo Space / Espacio estéreo

Question: How can two channels suggest space? Explore mid-side, panning laws, interchannel correlation, phase, mono compatibility, width. Interactive vectorscope and optional 3D time/correlation point cloud; explicitly distinguish signal-space visualization from physical localization. Test known mono, inverted and stereo fixtures; allow mono fold-down as explicit experiment only. Expert matrix equations and channel layout metadata.

## E11 — Mastering Studio / Estudio de masterización

Question: Why can the same song sound different? Controlled gain, EQ, dynamic range compression, clipping and limiting applied to a common source. Show dynamics, spectra, waveform, true peak and loudness before/after. Explain why different masters cannot isolate codec effects; provide level-matched optional comparison. Experimental processing must never leak into pure playback. Expert parameters and gain staging, method and limitations. Test known clipping, gain and compressor behavior.

## E12 — Hardware Room / Sala de equipos

Question: What happens between file and ears? Interactive chain: encoding -> decode -> application processing -> browser -> OS -> USB DAC/interface or Bluetooth -> amplifier -> headphones/speakers -> room/ear. Explain DAC reconstruction, sample-rate conversion, dynamic range, noise, impedance/sensitivity, distortion and Bluetooth codecs. Show measured vs unknown components from Audio Quality Center; do not invent DAC capabilities. Educational simulations are clearly labeled, not measurements of actual hardware. Link to OS setup guides and optional future companion. No hardware sales pitches.

## Shared exhibit requirements

Use the same core DSP and data model across exhibits and Audio Lab. Each has an actual interactive acceptance case and at least one expert testable numerical claim. Bilingual titles, glossary and sources. Use meaningful graph settings and legends. Provide accessible text and keyboard inputs and avoid a scene whose only interaction is orbiting a 3D object. The goal is to discover a scientific relationship through manipulation. Maintain a curriculum matrix mapping each concept to an exhibit, interactive control, expected behavior, test fixture, reference and EN/ES content status.
