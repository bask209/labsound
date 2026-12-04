# LabSound

**See sound. Hear the difference. · Mira el sonido. Escucha la diferencia.**

LabSound is a free, open, bilingual (English/Spanish) interactive museum of sound and an audio laboratory that runs entirely in your browser. Build waves from harmonics, look inside real recordings, compare lossless and lossy encodings sample by sample, and run honest blind ABX tests. Your audio never leaves your device.

- No ads, subscriptions, accounts, cookies or paid services. Static hosting on Cloudflare's free plan, with Cloudflare's cookieless Web Analytics for aggregate page statistics (see the privacy page and docs/DECISIONS/OWNER-ADDENDUM-2026-11-30.md). Personal audio never leaves the device.
- The code is Apache-2.0. The sample library includes eight procedural CC0 recordings and seven real recordings with CC0, public-domain or CC BY 3.0 terms. [Sample credits and sources](docs/SAMPLES.md)
- Status, verified results and open gaps are in [docs/STATUS.md](docs/STATUS.md) and [docs/RELEASE_GATES.md](docs/RELEASE_GATES.md).

## What works today

| Area | EN route | ES route |
|---|---|---|
| Home with live Fourier instrument | `/en` | `/es` |
| Fourier Factory (harmonic mixer, phasors, Gibbs, FFT leakage lab) | `/en/museum/fourier` | `/es/museo/fourier` |
| Frequency Universe (real 2D/3D spectrograms, linked cursor + slice) | `/en/museum/frequency-universe` | `/es/museo/universo-de-frecuencias` |
| Lossy Compression (FLAC vs MP3/AAC/Opus/Vorbis: aligned, loudness-matched, residual, sample-synchronous switching) | `/en/museum/lossy` | `/es/museo/con-perdida` |
| Wave Room (superposition, beats, cancellation, wavelength) | `/en/museum/waves` | `/es/museo/ondas` |
| Loudness Illusion (randomized level-preference experiment, BS.1770 meters) | `/en/museum/loudness-illusion` | `/es/museo/ilusion-de-sonoridad` |
| Human Perception (adaptive pitch/gap experiments, masking, fixed-level HF tones) | `/en/museum/perception` | `/es/museo/percepcion` |
| Hardware Room (playback chain with evidence labels, headphone voltage) | `/en/museum/hardware` | `/es/museo/equipos` |
| Formal blind ABX with exact binomial statistics | `/en/challenges/abx` | `/es/retos/abx` |
| Your Hearing hub, My Results (local history, export/import/delete) | `/en/your-hearing`, `/en/my-results` | `/es/tu-audicion`, `/es/mis-resultados` |
| Audio Lab (local file decode, inspection, loudness, spectrogram, two-file comparison) | `/en/lab` | `/es/laboratorio` |
| Audio Quality Center (labelled diagnostics, OS guides) | `/en/audio-quality` | `/es/calidad-de-audio` |
| Open Science, Glossary, Privacy | `/en/open-science` … | `/es/ciencia-abierta` … |

The other five museum rooms (Digital Microscope, Lossless, DSD, Stereo, Mastering) are listed as "in preparation" and are not published until they meet the same bar.

## Requirements (CPU-only Linux is enough)

- Node.js ≥ 22 (tested with 24.15) and npm.
- For regenerating sample audio: FFmpeg 7 with libmp3lame, libopus and libvorbis on `PATH`.
- For regenerating reference fixtures: [uv](https://docs.astral.sh/uv/) (creates a Python 3.12 venv with NumPy/SciPy).
- No GPU is needed for anything. WebGPU is used only on visitors' devices when available.

## Commands

```sh
npm ci                     # install exact locked dependencies
npm run dev                # local dev server
npm run check:i18n         # EN/ES message parity (keys, placeholders, plurals)
npx tsc -p tsconfig.json   # typecheck
npm test                   # unit + independent reference tests (Vitest, CPU)
npm run build              # static build to dist/ + asset audit vs Cloudflare Free caps
npm run preview            # serve dist/ like Cloudflare (html routing, 404, _headers) on :4321
npx playwright install chromium && npm run test:e2e   # end-to-end, EN/ES, privacy network audit
npm run samples            # rebuild the procedural recordings deterministically (needs FFmpeg)
npm run fixtures           # rebuild independent golden fixtures (needs uv)
```

## Project layout

```
src/contracts/     shared, versioned data contract (types only)
src/lib/dsp/       FFT, windows, spectra, STFT, Kaiser resampler, quantisation, Fourier series
src/lib/audio/     native-rate WAV/AIFF/FLAC decoders, lossy probes, decode router
src/lib/loudness/  ITU-R BS.1770-5 loudness, true peak, gain decisions
src/lib/alignment/ cross-correlation lag estimation
src/lib/compare/   controlled comparison pipeline (align → loudness → gain → residual)
src/lib/experiments/ ABX state machine and exact statistics
src/lib/playback/  shared AudioWorklet transport engine (public/worklets/*)
src/lib/i18n/      route table, EN/ES dictionaries, locale formatters
src/components, src/views, src/layouts, src/styles   UI
fixtures/          independent NumPy/SciPy/FFmpeg golden data (not derived from src/)
tests/unit, tests/reference, tests/e2e
docs/              status, ADRs, science notes, reviews, evidence
spec/              the original specification baseline (unchanged)
```

## Deployment

See [docs/DEPLOY.md](docs/DEPLOY.md). CI (GitHub Actions) runs every check above; on success on `main`, it deploys `dist/` to Cloudflare Workers Static Assets (free plan, no Worker script, no paid bindings).

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md).
