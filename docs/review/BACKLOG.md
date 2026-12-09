# Prioritized improvement backlog (review 2026-11-30)

Status legend: ☐ open · ◐ in progress · ☑ done (with evidence link). Owner O/A/S. Work happens on branch `integration` (or `wp/*` worktrees merged into it); nothing reaches `main` (auto-deploy) without owner approval.

## P0 — defects, validity, core experience
- ☐ P0-1 (Owner) Disable Cloudflare Web Analytics auto-injection on labsound.org (dashboard → Web Analytics / RUM). Reversible. Steps in RELEASE_READINESS.md.
- ◐ P0-2 (O) Persist experiment state across locale switch (ABX incl. hidden assignment, answers, trial index; Spot; Loudness; Perception) — resume after re-prepare, never re-randomize.
- ☑ P0-3 (O) Frequency Universe: shared transport — playhead on spectrogram, click/keyboard to seek, loop selection.
- ☑ P0-4 (O) Layout defects: ABX setup grid overlap; wrapped segmented controls; ABX/Spot panels to new design system; focus-into-view under sticky header; remove `bluetooth` from Permissions-Policy.
- ◐ P0-5 (O+S) Audio Lab redesign: workflow chooser (A prepared examples with versions, B generate variants — only when encoders verified, C compare multiple), linked waveform + spectrogram with selection, interval playback, CSV/JSON export.
- ◐ P0-6 (O) Distinct room identities (layout, interaction model, signature moment per room).
- ◐ P0-7 (O+A) Investigate mode → "method cards": equations, parameters, raw data export, numerical experiment, references, uncertainty.
- ☐ P0-A (A) Scientific audit findings (whatever Astra reports as P0 is inserted here with priority over all O work).

## P1 — missing core scope
- ☐ Rooms: Digital Microscope, Lossless, Stereo (S engine W2a → O rooms), DSD World (S → O), Mastering Studio (S → O; experimental playback mode).
- ☐ Browser encoders for Workflow B: WebCodecs AudioEncoder (Opus; AAC where available) + license-reviewed WASM for MP3/Vorbis/FLAC (S, A license).
- ☐ ML: CPU-trained matching/confidence model vs deterministic baseline, source-level splits, model card (S, A).
- ☐ Lossless provenance analyzer with abstention and visual evidence (S, A, O).
- ☐ Worker pipeline + cancellation (S W2b); WebGPU compute for batched STFT with CPU parity + benchmarks (S, A).
- ☐ Formats: ALAC, WavPack, DSF/DFF; WebCodecs path (S). ◐ Firefox MP3 576-sample delay fix (S-10, prompt sol-firefox.md).
- ☐ End-to-end digital null test through the real playback graph; underrun stress (S, A).

## P2 — breadth and delight
- ☐ Library to ~24 clips incl. verified CC0/CC-BY real recordings (O curation, A license audit, S pipeline).
- ◐ Games (4/9 done): Guess the codec, Frequency hunter, Stereo detective, Audio memory, Beyond CD, progressive difficulty, null trials in ABX (O, S).
- ☑ Equipment profiles linked to results (O).
- ☑ Inline glossary tooltips (static text scope) (O).
- ☑ Global settings panel (language, theme, depth, starting volume; reduced motion follows the OS setting) (O).

## P3 — reach and release
- ◐ Genuine localized guides (3 done: FLAC vs MP3, ABX, spectrogram) + tools for FLAC vs MP3/AAC/DSD, WAV vs FLAC, ABX test, spectrogram, bit depth, sample rate, dithering, loudness (O).
- ◐ Structured data (Article/Breadcrumb on guides) (WebSite, LearningResource, SoftwareApplication) (O).
- ◐ SBOM, `npm audit` gate, header tests in CI (S); ☑ Firefox/WebKit cross-browser suite in CI (run 46519745292).
- ◐ Release readiness report + owner hardware validation procedure written (RELEASE_READINESS.md); Astra review pending (O, A).
