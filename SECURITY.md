# Security policy

LabSound is a static site: there is no server-side code, database or upload endpoint. All audio parsing happens in the visitor's browser, so the main attack surface is the file parsers (WAV, AIFF, FLAC, lossy probes) and imported JSON.

## Reporting a vulnerability

Please use GitHub's private vulnerability reporting for this repository (**Security → Report a vulnerability**). Do not open a public issue for security problems. Include the affected route or module, a minimal reproducing file if possible, and the browser/version.

## What we already do

- Parsers validate signatures, chunk sizes, arithmetic overflow and declared sample counts before allocating; malformed, truncated and absurd-size inputs are covered by regression tests (`tests/unit/audio-*.test.ts`).
- Strict Content-Security-Policy (hash-based, no `unsafe-inline`/`eval`; `wasm-unsafe-eval` only), `frame-ancestors 'none'`, COOP/COEP/CORP, `nosniff`, no-referrer, restrictive Permissions-Policy (`public/_headers`).
- All dependencies are served from the same origin; no third-party scripts, fonts or analytics.
- An automated browser test records every network request while a local file is analysed and fails if anything is sent anywhere.
