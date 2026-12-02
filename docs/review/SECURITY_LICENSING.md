# Security and licensing audit (review 2026-11-30)

## Dependencies
- `npm audit` (all deps, 2026-11-30): **0 vulnerabilities**. CI now fails on high/critical (`npm audit --audit-level=high`).
- Runtime SBOM (CycloneDX, `npm sbom --omit dev`): `docs/review/evidence/sbom-runtime.cdx.json`, 238 components. Licenses: MIT 198, ISC 10, BSD-2 10, Apache-2.0 5, BlueOak 3, BSD-3 3, OFL-1.1 2, CC0 2, CC-BY-4.0 1, 0BSD 1, and LGPL-3.0+ 3 (`sharp`/libvips).
- **LGPL `sharp` is build-time only** (Astro's image service). Verified that no sharp/libvips code is in `dist/` (the only matches are the English word "sharp" in content).
- **Code shipped to browsers:** [Third-party notices](../../THIRD_PARTY_NOTICES.md) list the shipped dependencies, fonts and codec libraries. The site copies the committed text to `/third-party-licenses.txt` and links to it from every footer.

## Maintaining shipped notices

The root Astro integration publishes `/LICENSE.txt`, `/NOTICE.txt` and `/models/LICENSES.txt` during development and in the static output. Production builds trace client, worker and CSS sources, check inline and public scripts, and verify source archives against the SHA-256 values in `public/sources/README.txt`.

When a dependency or source release changes, run `npm run build` to produce the distribution and its trace. If the build reports stale inventories, run `npm run notices`, review the changes to `THIRD_PARTY_NOTICES.md` and `public/third-party-licenses.txt`, then rerun `npm run build`. Commit those files with the changes that affect them.

Review changes to a pinned inline runtime before updating its digest and attribution in `scripts/notices/inline-scripts.mjs`. First-party public scripts require an explicit entry in `scripts/notices/inventory.mjs` and must match their deployed copies.

## Audio content
- 8 sample recordings: original works generated for the project, CC0 (manifest provenance: generator script + seed). Encodes made with FFmpeg (LGPL build tool, not shipped).
- Planned real recordings: candidate list being researched (CC0 / CC BY only, recording-level licence required). Astra license audit pending before any import.

## Headers and browser security (verified by `tests/unit/headers.test.ts`)
CSP `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'` (`_headers`) plus Astro hash-based `script-src`/`style-src` with `'wasm-unsafe-eval'` (meta CSP); COOP same-origin + COEP require-corp (cross-origin isolation for SharedArrayBuffer/worklets); CORP same-origin; nosniff; `Referrer-Policy: no-referrer`; Permissions-Policy denies camera, microphone, geolocation, payment, USB, serial and HID. `bluetooth` was removed (unrecognised token, console warning).

## Privacy
- Personal audio is decoded and analyzed in the page; e2e network audits assert that no request carries file bytes and that no third-party requests occur (Chromium).
- **Open P0-1:** production HTML gets a Cloudflare Web Analytics beacon injected at the edge (zone setting, not in the repo). CSP blocks it, so no data is sent, but the privacy promise needs the injection turned off. Owner action is in RELEASE_READINESS.md.

## Parsers and fuzzing
- WAV/AIFF/FLAC parsers: existing malformed-input unit tests (truncation, bad chunk sizes, CRC failures). **Not fuzzed** yet: UNVERIFIED. Planned: property-based fuzzing (random mutations of valid fixtures with a time and memory budget) as part of Sol's W2b worker package, since the parser runs in a worker with cancellation.
- File size cap and decode in a worker are pending (W2b). Today a huge file decodes on the main thread.
