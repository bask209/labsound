# ADR-006 — Cloudflare Web Analytics with a narrow CSP exception

> **Superseded by ADR-010 (2026-12-21): no analytics script on any page.**

Status: accepted on `integration` 2026-11-30 (not yet deployed). Authority: OD-2026-11-30.

## Context
Production already has Web Analytics enabled for labsound.org with **automatic injection**. Cloudflare's edge inserts the tag below, but only for browser-like requests; a plain `curl` does not receive it:
`<script type="module" src="https://static.cloudflareinsights.com/beacon.min.js/v…" integrity="sha512-…" crossorigin="anonymous" data-cf-beacon='{"token":"…","r":1,"spa":2}'>`
LabSound's hash-based CSP blocked it, so no analytics was collected and every page logged a console error.

## Measured behaviour (2026-11-30, Chromium against production, CSP bypassed in the test browser only)
- The script is served by `static.cloudflareinsights.com` with `Access-Control-Allow-Origin: *` and `Cross-Origin-Resource-Policy: cross-origin`. It is therefore compatible with our COEP `require-corp`, and `crossOriginIsolated` stays `true`.
- Reports go to the **same origin**: `POST https://labsound.org/cdn-cgi/rum`. `connect-src 'self'` already covers this.
- Payload keys: `startTime, pageloadId, eventType, nt, location, versions, bi, memory, firstPaint, firstContentfulPaint, timingsV2, siteToken, st`. `location` is the full page URL. LabSound never writes query strings, hashes or titles from private data (source grep: no `pushState`, `replaceState`, hash or title writes).
- No cookies, `localStorage` or `sessionStorage` set by the beacon.
- Evidence: `docs/review/evidence/analytics-payload-production.txt`, produced by `scripts/check-analytics.mjs`.

## Decision
- **Keep automatic injection**; do not add a manual snippet, which would duplicate beacons.
- Add exactly one source to `script-src`: `https://static.cloudflareinsights.com/beacon.min.js/`. The trailing slash makes it a path prefix that covers only the versioned beacon files. No other path or subdomain is allowed, no `unsafe-inline` or `unsafe-eval`, and `connect-src` is unchanged.
- Cloudflare injects the integrity attribute (SRI). It is honoured by the browser and needs no CSP change.
- Network-audit e2e tests allow only (a) a GET for that beacon prefix and (b) a same-origin POST to `/cdn-cgi/rum` whose body contains no private markers and whose `location` has no query or hash. Everything else external still fails. A dedicated e2e test proves that another script on the same Cloudflare host, and an arbitrary external script, are both refused by CSP while the beacon runs.

## Consequences
- The privacy page (EN/ES) now discloses analytics and its fields. Footer and home promises no longer say "no tracking".
- If Cloudflare changes the beacon path or host, analytics silently stops (fail-closed). `scripts/check-analytics.mjs` detects it.
- **UNVERIFIED:** the final page-unload event that carries LCP, CLS and INP was not observed in headless Chromium. It must be confirmed in the Web Analytics dashboard after deployment.

Rollback: remove the source from `astro.config.mjs` (fail-closed, as before) or disable the site in the Web Analytics dashboard.
