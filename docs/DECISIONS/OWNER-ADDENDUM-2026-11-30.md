# Owner decision addendum OD-2026-11-30 — Cloudflare Free ecosystem and website analytics

Version 1 · recorded 2026-11-30 · source: owner directive "independent review — phase 2", §1.
Status: **in force.** It supersedes conflicting earlier instructions. The original specification under `spec/` is kept unchanged as historical evidence. Each clause that is now superseded is listed below with what replaces it.

## Decisions
1. **Approved:** Cloudflare Web Analytics, Real User Monitoring (RUM), and Cloudflare's traffic, DNS, security and performance analytics.
2. **Approved:** Cloudflare's free security, performance, networking, developer and hosting capabilities, when they bring a real product benefit and **cannot cause charges**. Products that are free up to an allowance and then bill automatically are **not** approved by this addendum (§5.7 of the directive).
3. **Unchanged:**
   - The site is free to every visitor, and the owner's recurring infrastructure cost is zero (apart from the domain).
   - No ads, subscriptions, affiliate links, mandatory accounts or monetisation.
   - No third-party advertising trackers, no fingerprinting, no external (non-Cloudflare) analytics providers, and no paid tiers or automatic upgrades.
4. **Non-negotiable:** the following are never transmitted to anyone, including Cloudflare analytics: personal audio, file names, audio metadata, hashes, fingerprints, listening-test answers, results, equipment profiles, embeddings, ML features, or any derived private analysis. Personal audio processing and audio ML inference stay on the visitor's device.

## Superseded or clarified clauses of the original specification
| Clause | Original text (abridged) | Now |
|---|---|---|
| spec/11 §1 | "no mandatory telemetry, no third-party tracking or advertising" | Cloudflare's cookieless Web Analytics/RUM is permitted as ordinary website analytics. It is not advertising tracking and must not identify or profile people. Advertising trackers remain prohibited. |
| spec/01 REQ-06 | "no hidden telemetry" | Analytics must be **disclosed** (privacy page EN/ES). It must not run hidden, and the site must keep working when it is blocked. |
| spec/10 (hosting) | Static hosting on Cloudflare Free | Unchanged as the default. Other free Cloudflare services are allowed under decision 2, after the cost review in `docs/infrastructure/CLOUDFLARE_FREE.md`. |
| README "no tracking" | — | Now reads: no ads, no accounts, no cookies; audio never leaves the device. |

## What this addendum does *not* authorise
Public deployment of application changes, merging into `main`, paid subscriptions, account-wide destructive or security changes, or any product that bills on overage. Each still needs explicit owner authorisation.

## Implementation
See ADR-006 (narrow CSP exception, network-audit allowlist, payload verification).
