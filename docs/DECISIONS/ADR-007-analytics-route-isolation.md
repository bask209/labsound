# ADR-007 — Analytics isolation: beacon refused on private workflows

> **Superseded by ADR-010 (2026-12-21): no analytics script on any page.**

Status: accepted on `integration` 2026-12-02 (not deployed). Refines ADR-006. Authority: OD-2026-11-30 (free Cloudflare Web Analytics allowed) and spec/15 §11 (stronger separation, prefer disabling analytics on sensitive routes, owner approval before infrastructure changes).

## Context
Cloudflare injects the Web Analytics beacon into every HTML response at the edge (automatic setup). ADR-006 allowed the beacon in the site-wide CSP. An allowed script runs with the page's privileges: it can read the DOM (file names in inputs, results on screen) and same-origin storage. Observing safe payloads once does not bind future script versions. Astra A5/A6 rated the resulting privacy guarantee insufficient.

## Options and what each guarantees

| Architecture | Guarantees | Cannot guarantee | Needs |
|---|---|---|---|
| A. ADR-006 (beacon allowed everywhere) | Reports go only to labsound.org (CSP `connect-src 'self'`) | That the script never reads private DOM or storage on any page | — |
| **B. Route-level CSP (this ADR)** | On Lab, listening tests/challenges, My Results, Your Hearing and the Audio Quality Center the browser **refuses to execute** the beacon even when the edge injects it; no analytics request can originate there; a new route is private by default (allowlist) | On public pages the beacon could read same-origin storage (saved results in IndexedDB, preferences/profile in localStorage); the protection relies on the CSP meta tag being delivered intact | Code only (no infrastructure change) |
| C. B + Web Analytics path rules | As B, and the edge stops injecting on private paths (no console CSP noise) | Same storage limit as B | Dashboard change → owner approval |
| D. Private workflows on an analytics-free origin (e.g. `lab.labsound.org`, separate storage partition) | Beacon code can never reach private DOM **or** private storage, because they live on another origin | Users' existing local results on labsound.org must be migrated or start fresh; cross-origin links | New hostname on Cloudflare Free + migration → owner approval |
| E. Remove analytics entirely | Strongest; nothing to reason about | Loses public-page analytics the owner authorized | Owner decision |

## Decision
Adopt **B** now; recommend **D** (or E) to the owner if the guarantee must extend to locally stored results. C is optional hygiene.

Implementation: `astro.config.mjs` no longer lists the beacon in `script-src`; `src/layouts/Base.astro` adds it per page through `Astro.csp.insertScriptResource` only when `analyticsAllowed(routeId)` (`src/lib/analytics-policy.ts`, an explicit allowlist of public content routes). The header CSP in `public/_headers` sets no `script-src`, so the per-page meta policy is decisive.

## Evidence
- Built pages: `/en`, museum rooms (except Perception and Loudness Illusion), guides, glossary, privacy, open-science and the challenges index carry the beacon source; `/en/lab`, `/en/challenges/abx`, all challenge games, `/en/my-results`, `/en/your-hearing`, `/en/audio-quality`, the GPU diagnostic, `/en/museum/perception` and `/en/museum/loudness-illusion` (and ES equivalents) do not.
- Amendment (Astra A7, P1): Perception shows a visitor's measured thresholds, a free-text equipment note and heard marks; Loudness Illusion shows their choices and score. Both rooms left the allowlist; the private-route injection test now covers 16 routes.
- e2e (Chromium + Firefox locally, WebKit in CI): `analytics policy covers every route` checks every EN/ES route; `private workflows refuse the analytics beacon even when the edge injects it` injects the real tag on 16 private routes and requires a CSP refusal, zero beacon execution and zero `/cdn-cgi/rum` requests; the public-page test keeps the narrow exception (other scripts on the same host refused).
- `scripts/check-analytics.mjs` (post-deploy, owner-authorized): requires beacon events on a public page, a CSP refusal on the Lab and no analytics traffic while a synthetic private file is analyzed.

## Consequences
- Analytics no longer counts visits to private tools (the owner sees public-content traffic only).
- Private pages log one CSP violation in the console for the injected tag until option C is applied.
- Privacy page (EN/ES) states which pages run analytics and the remaining same-origin storage limit.

Rollback: re-add the beacon to `scriptDirective.resources` in `astro.config.mjs` (restores ADR-006).
