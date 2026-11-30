# ADR-001 · Application stack and hosting

- **Date / status / owner:** 2026-11-30 · Accepted · Opus 5.5 (supervisor). Attacked by Astra (`docs/reviews/astra-architecture-review.md`).
- **Constraints:** static hosting on Cloudflare Free, all computation client-side, CPU-only development host, EN/ES static routes, ≤200 KB compressed homepage JS target, Apache-2.0.

## Options considered
1. Astro static + React islands (spec proposal).
2. **Astro static + Preact islands** (chosen).
3. SPA (Vite + router) — rejected: weaker static, crawlable, localized HTML for every lesson.

## Decision
- **Astro 7.4.13**, `output: 'static'`, one dynamic route file generates every localized path from a single route table (`src/lib/i18n/routes.ts`). Only routes in `LIVE_ROUTES` are built, so unfinished rooms are never published.
- **Preact 11** instead of React: same component model, ~4 KB runtime vs ~45 KB, which keeps the homepage under budget. Deviation from the spec's *proposed* stack, justified by spec 09's budget.
- **Single repository with module boundaries** (`src/lib/{dsp,audio,loudness,alignment,experiments,playback}`) instead of workspace packages. Astra agreed: a monorepo split brings little scientific leverage at this scale. Engine modules must not import UI code (to be enforced by a lint rule).
- **Hosting:** Cloudflare **Workers Static Assets with no Worker script** (`wrangler.jsonc`). Verified 2026-11-30 at developers.cloudflare.com (pages dated 2026-11-12 to 2026-11-28): asset requests are free and unlimited and never invoke Worker code; 25 MiB per file; 20,000 files per version; `_headers` applies to static assets. No KV/R2/D1/DO/AI bindings. Range requests return 200 with the full file (acceptable: clips are small).
- **CSP:** Astro `security.csp` hashes its own inline scripts/styles into a `<meta>` CSP; `_headers` adds `frame-ancestors`, COOP/COEP/CORP and other headers that cannot go in a meta tag. `'wasm-unsafe-eval'` is allowed for WebAssembly only.
- **CI/CD:** GitHub Actions on the public repo (owner request, 2026-11-30): tests, i18n parity, build, asset audit, Playwright; deploy job runs `wrangler deploy` with repository secrets after CI succeeds on `main`.

## Consequences / rollback
- `wrangler rollback` (or redeploying a previous `dist-<sha>` artifact from CI) restores a prior static version.
- Custom domain stays unset until the owner registers it; `LABSOUND_SITE_URL` controls canonical URLs.
