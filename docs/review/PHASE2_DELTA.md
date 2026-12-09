# Phase 2 delta report (started 2026-11-30 17:23)

Baseline checked at the start (not assumed): `main` = 26e4aed (production); `integration` = 4b02154; worktrees under `.worktrees/` (sol-fx, sol-w2a, sol-w2b). Codex usage was locked (verified with a live call, "try again at 7:15 PM"). Sol W2a had partial, uncommitted work, which was preserved. Disk: 78 GB free; RAM: 8 GB available.

## Status columns
**Impl** = implemented locally · **Int** = committed to `integration` · **IndepV** = independently verified (by Astra, or by an independent reference/fixture rather than the implementing agent) · **Ready** = ready for production (all release gates) · **Prod** = deployed to labsound.org.

| Item | Impl | Int | IndepV | Ready | Prod | Evidence / note |
|---|---|---|---|---|---|---|
| Owner addendum OD-2026-11-30 + ADR-006 | ✓ | ✓ | – (Astra queued) | – | – | docs/DECISIONS |
| Web Analytics: narrow CSP exception | ✓ | ✓ | partial (real production payload inspected; e2e proves only the beacon path runs) | – | – | evidence/analytics-payload-production.txt |
| Bilingual privacy disclosure of analytics | ✓ | ✓ | – | – | – | src/content/privacy.ts |
| Network audit allowlist + private-marker checks | ✓ | ✓ | ✓ (test executes real CSP) | – | – | tests/e2e/site.spec.ts |
| Cloudflare Free inventory + cost risk | ✓ | ✓ | partial (official docs read 2026-11-30; Astra review queued) | n/a | n/a | docs/infrastructure/CLOUDFLARE_FREE.md |
| Zone: Always Use HTTPS, TLS ≥ 1.2, www→apex 301, DNSSEC | ✓ | n/a | ✓ (curl / dig checks) | ✓ | **✓ live** (zone settings, not app code) | CLOUDFLARE_FREE.md; DNSSEC verified 2026-12-01 12:00 (DS 2371/13/2 published, `delv` fully validated) |
| Manifest revalidation (`_headers`) | ✓ | ✓ | ✓ (unit test + emulator) | – | – | tests/unit/headers.test.ts |
| Sol W2a engine (sampling, stereo, lossless toy, FLAC stats) | ✓ | ✓ | partial (independent closed-form/fixture tests by Sol; Astra audit queued) | – | – | 342 → 343 unit tests |
| **Digital Microscope room** | ✓ | ✓ | partial (e2e checks 30 kHz→18 kHz alias and SNR 98.0 vs 98.1 dB theory) | – | – | e2e |
| **Stereo Space room** (live matrix, measured vectorscope) | ✓ | ✓ | partial (e2e: r(L,−R) = −r, width 0 → r = 1) | – | – | e2e |
| **Lossless room** (exact round trip + SHA-256, exact Rice bits) | ✓ | ✓ | partial (e2e: 0 differences, equal hashes, noise > 85 %) | – | – | e2e; S-11 found in Sol's metric |
| Wave Room interference field | ✓ | ✓ | partial (e2e: exact cancellation on the symmetry axis with opposite polarity) | – | – | e2e |
| Homepage first-discovery pad | ✓ | ✓ | – | – | – | e2e (keyboard-only completion) |
| Method cards for the 3 new rooms; axe 56/56 | ✓ | ✓ | ✓ (axe) | – | – | a11y.spec.ts |
| Real-recording training set (9 items) | ✓ | script only | – (licence audit queued) | n/a | n/a | fixtures/datasets/real (git-ignored) |
| Firefox MP3 576-sample delay (S-10) | Sol | ✓ (merge, gate 392 unit + 131 e2e) | Sol: Firefox 159 + Chromium 41/41 matrix; Astra re-audit pending | – | – | WebKit via CI; ambiguous fixture intentionally left untrimmed |
| **Loudness war** (Loudness room signature) | ✓ | ✓ a219cf9 | partial (unit: EBU 3341 short-term −23.0 LUFS, agrees with reference meter; e2e: gap > 3 LU, matched ≤ 0.1 LU by re-measurement) | – | – | normalisation also verified in browser at 0.00 LU |
| **Digital volume vs bit depth** (Hardware room signature) | ✓ | ✓ 5fb3be6 | partial (unit: TPDF SNR = 6.02N + 1.76 − 4.77 dB; 1 dB attenuation = 1 dB SNR) | – | – | render race found by repeated e2e runs, fixed |
| **Masking map** (Perception room signature) | ✓ | ✓ bfb0f67 | partial (unit: Bark values, Schroeder slopes; model labelled illustrative) | – | – | marks never stored |
| SEO: JSON-LD on exhibits and home, og:locale | ✓ | ✓ 26acc74 | ✓ (e2e parses JSON-LD) | – | – | sitemap with hreflang alternates already present |
| **Astra audit A1** (fidelity, listening tests) | ✓ | ✓ docs/review/ASTRA_A1.md | n/a (is the independent check) | – | – | 2 P0, 9 P1; scoped queue finished in one window |
| A1 P0: AAC conflicting timing double-trim | Sol | ✓ (merge wp/sol-aac) | Sol reproduced both Astra cases vs FFmpeg endpoints, fixed; Astra re-check queued (A3) | – | – | PCM preserved, `delayRemoved: false` |
| A1 P0: ABX completes without hearing X | ✓ | ✓ eb07c31 | e2e: answers locked until ≥0.5 s of X rendered; Astra re-check queued (A3) | – | – | error events invalidate; key repeat ignored |
| A1 P1s (loudness war, digital volume, null rule) | ✓ | ✓ eb07c31 | e2e + unit (+∞ for identical samples) | – | – | EN/ES |
| **Astra audit A2** (claims, spectra, parsers, XSS) | ✓ | ✓ docs/review/ASTRA_A2.md | n/a | – | – | 7 P1, 17 P2; all 5 HTML sinks clear |
| A2 numerical claims (Item 1) | ✓ | ✓ 357a1e9 | unit (staircase bound) | – | – | voltage formula, BT rates, Fourier/noise/microscope wording, 16 kHz scope |
| A2 spectra + parsers (Items 2–3) | Sol running | – | – | – | – | wp/sol-a2fix |
| **DSD engine** (DSF/DFF, decimation) | Sol | ✓ bb6b7eb | partial (Sol: SciPy kernels, FFmpeg decode agreement); Astra A3 queued | – | – | educational order-2 modulator, labelled |
| **DSD World room** (flagship) | ✓ | ✓ 7f1fe5d | partial (unit: density = (1+x)/2, real-file sine phase, noise rise; e2e: DSF = DFF all 11,289,600 bits) | – | – | room 11 of 12 |
| **Mastering DSP** (EQ, compressor, TP limiter, clippers) | Sol | ✓ 7e65057 | partial (Sol unit tests); Astra A3 item 3 running | – | – | |
| **Mastering Studio room** (room 12) | ✓ | ✓ 357a1e9 | partial (unit: chain order/bypass, LTAS −6 dB, loud preset raises LUFS within −1 dBTP; e2e: matched ≤ 0.1 LU re-measured, untouched = 0 LU) | – | – | experimental playback, labelled; all 12 rooms now built |
| **ML: matching + provenance** (CPU-trained) | Sol | ✓ 3b7c5b1 | partial (source-disjoint holdout; model cards; Python/TS parity) | – | – | matching advisory only (did not beat xcorr); provenance abstains, no probability shown |
| **Audio Lab provenance panel** | ✓ | ✓ (this commit) | e2e (runs locally, 3 honest statuses, no network) | – | – | quotes holdout precision/recall/false flags |
| **Astra audit A3** (re-check, DSD, mastering) | running | – | – | – | – | items 1–2 written: AAC fix confirmed; new ABX gate P0 found and fixed (non-mutating X alias, consecutive-report crediting, per-session reset) |
| Browser encoders, WebGPU compute | Sol running (wp/sol-enc, wp/sol-gpu) | – | – | – | – | encoder UI (Audio Lab workflow B) by Opus after the engine lands |

## Previous findings now resolved (on integration)
P0-3 transport, P0-4 layout, S-1/S-5/S-6/S-8 science fixes, Firefox/WebKit CI, 3 of the 5 missing rooms, the analytics CSP conflict (P0-1, now *enable* rather than *disable*), the HTTPS redirect gap, www duplicate content.

## Still open (honest)
- **Rooms:** all 12 built (DSD World and Mastering Studio added today).
- **Missing features:** browser encoders and GPU compute (both with Sol now).
- **Firefox MP3 timing:** fixed on integration (Sol WP-FX, df2cf65); trim is derived from declared delay/padding and the native frame count; ambiguous cases are left untouched and reported `delayRemoved: false`.
- **Independent review:** Astra A1 and A2 complete (findings above); A3 (DSD, mastering, re-check of A1 fixes) running.
- **Library:** still 8 synthetic clips publicly.
- **Production:** still the pre-review build. Nothing in the app has been deployed, and deploying needs owner approval.
