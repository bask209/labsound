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
| Zone: Always Use HTTPS, TLS ≥ 1.2, www→apex 301, DNSSEC | ✓ | n/a | ✓ (curl / dig checks) | ✓ | **✓ live** (zone settings, not app code) | CLOUDFLARE_FREE.md; DNSSEC pending DS publication |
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
| Astra independent audit | running | – | – | – | – | started 00:16, hit the Codex limit mid-run; resumes 05:18 |
| DSD, Mastering engines | – | – | – | – | – | Sol queued after WP-FX |
| Browser encoders, ML + provenance, WebGPU compute | – | – | – | – | – | Sol wave 2 (after merges) |

## Previous findings now resolved (on integration)
P0-3 transport, P0-4 layout, S-1/S-5/S-6/S-8 science fixes, Firefox/WebKit CI, 3 of the 5 missing rooms, the analytics CSP conflict (P0-1, now *enable* rather than *disable*), the HTTPS redirect gap, www duplicate content.

## Still open (honest)
- **Rooms:** DSD and Mastering are not built (10 of 12 rooms exist).
- **Missing features:** no browser encoders, ML, provenance analyzer or GPU compute yet.
- **Firefox MP3 timing:** fixed on integration (Sol WP-FX, df2cf65); trim is derived from declared delay/padding and the native frame count; ambiguous cases are left untouched and reported `delayRemoved: false`.
- **No independent Astra review** of anything in phase 2 yet.
- **Library:** still 8 synthetic clips publicly.
- **Production:** still the pre-review build. Nothing in the app has been deployed, and deploying needs owner approval.
