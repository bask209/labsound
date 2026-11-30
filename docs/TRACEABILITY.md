# Traceability: requirements → work packages → evidence

| Spec req | Work package (owner, branch) | Implementation | Evidence |
|---|---|---|---|
| REQ-01 free/open | WP-R (Opus) | LICENSE, NOTICE, THIRD_PARTY_NOTICES.md | docs/LICENSING.md |
| REQ-02 static, client-side | WP-I (Opus) | astro static, wrangler.jsonc (no script) | dist/asset-audit.json, docs/DEPLOY.md |
| REQ-03 CPU-only | all | no GPU deps | host inventory in docs/RESEARCH.md |
| REQ-04 EN/ES | WP-I (Opus) | src/lib/i18n/*, src/content/* | scripts/check-i18n.mjs, tests/e2e/site.spec.ts |
| REQ-05 fidelity | WP-E/WP-L (Sol, wp/sol-media, wp/sol-engine) | src/lib/audio, src/lib/playback, public/worklets | tests/reference/media.test.ts, tests/unit/playback-*.test.ts, ADR-004 |
| REQ-06 privacy | WP-I/WP-B | no network for user files; IndexedDB results | e2e privacy network audit |
| REQ-07 accessible/2D/no autoplay | WP-V (Opus) | 2D default, reduced motion, opt-in audio | e2e no-autoplay |
| REQ-08 neutrality | WP-A (Astra) | Open Science page, "what this does not show" in every room | src/content/science.ts |
| E02 Fourier | WP-X (Opus) + dsp (Sol) | src/components/fourier/* | tests/reference/fourier.test.ts, spectrum.test.ts |
| E03 Frequency Universe | WP-V | src/components/spectro/* | tests/reference/stft.test.ts |
| E06 Lossy | WP-L/WP-X | src/lib/compare/pipeline.ts, src/components/lossy/* | tests/unit/compare.test.ts, e2e Lossy room |
| 08 ABX | WP-B (Sol state engine, Opus UI) | src/lib/experiments/*, src/components/abx/* | tests/reference/abx.test.ts, stats.test.ts, e2e ABX |
| 07 loudness | WP-L (Sol) | src/lib/loudness/bs1770.ts | tests/reference/loudness.test.ts (NumPy + FFmpeg) |
| 07 alignment | WP-L (Sol) | src/lib/alignment/xcorr.ts | tests/reference/alignment.test.ts |
| 06 Quality Center | WP-I (Opus) | src/components/QualityCenter.tsx | screenshots |
