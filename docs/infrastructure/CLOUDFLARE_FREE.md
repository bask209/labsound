# Cloudflare Free: service inventory, cost risk and decisions

Reviewed 2026-11-30 against the official developer documentation; each page was read that day, with the page dates noted. The research notes are summarised here, and the evidence for each row is listed in it. Authority: owner addendum OD-2026-11-30.
**Rule:** nothing may be activated that can bill. Budget alerts and Workers "spending limits" are explicitly *not* hard caps (Cloudflare: "A spending limit is not an exact maximum bill").

## Zone state (measured with the API, 2026-11-30)
Plan: **Free Website**. Hosting: Workers Static Assets with **no Worker script**. Custom domains: labsound.org and www.labsound.org. `workers_dev` and preview URLs are off.

| Setting | Before | Now | Changed by | Rollback |
|---|---|---|---|---|
| Always Use HTTPS | off (http served 200) | **on** (http → 301 https) | Opus, 2026-11-30 17:40 | `PATCH settings/always_use_https {"value":"off"}` |
| Minimum TLS | 1.0 | **1.2** (TLS 1.1 refused, 1.2 OK) | Opus, 2026-11-30 17:40 | `PATCH settings/min_tls_version {"value":"1.0"}` |
| DNSSEC | disabled | **pending → active** (Cloudflare Registrar publishes the DS record) | Opus, 2026-11-30 20:00 | `PATCH dnssec {"status":"disabled"}` (disable before any registrar move) |
| www → apex | www served duplicate 200 | **301** to `https://labsound.org` + path, query kept (1 of 10 Single Redirect rules) | Opus, 2026-11-30 20:00 | `PUT rulesets/phases/http_request_dynamic_redirect/entrypoint {"rules":[]}` |
| HSTS | off | off (**planned**: max-age 6 months, no includeSubDomains, no preload, after one week of clean HTTPS) | — | — |
| Brotli / compression | on | Free default is **zstd** for text (measured: HTML, JS, JSON `content-encoding: zstd`). FLAC is served untouched (`audio/x-flac`, no content-encoding). | — | — |
| HTTP/3 | on | on | — | — |
| 0-RTT | off | off (replay risk, negligible gain for a static site) | — | — |
| Rocket Loader | off | **must stay off.** It rewrites and defers scripts and would break Astro hydration, AudioWorklet start-up and the CSP. | — | — |
| Email obfuscation | on | on (only rewrites pages that contain email addresses; LabSound pages contain none. If one is added, the injected script is blocked by CSP, so turn this off first.) | — | — |
| Bot Fight Mode | off | **off.** It cannot be bypassed and forces JS challenges; the docs do not guarantee that verified search crawlers are exempt on Free. | — | — |
| AI crawler / agent policies | all "Allow" | Allow (discoverability by search and research tools is wanted) | — | — |
| Web Analytics / RUM | automatic injection; refused by our CSP on every page (ADR-010) | Docs: on Free, RUM is on automatically **with EEA/GB/CH traffic excluded**. Owner to disable (stops injection and console noise). | — | Analytics & Logs → Web Analytics → labsound.org → Manage site → Disable |

## Service inventory
Legend: **Free/hard** = errors or stops at the limit and can never bill; **Billable** = can create charges or needs a subscription or payment method.

| Service | Free quota (docs) | At the limit | Payment method / subscription | LabSound need | Decision |
|---|---|---|---|---|---|
| Workers Static Assets (no script) | requests **free and unlimited**; 20,000 files per version; 25 MiB per file; 100 `_headers` rules | deploy rejected if over files or size | none | entire site (209 files, largest 2.7 MiB) | **Adopted.** Keep it script-free: any Worker script makes misses count toward 100k/day. |
| Workers (script) | 100k requests/day, 10 ms CPU | error 1027 / 1102 (fails closed) | none (Paid is $5/month and must not be enabled) | none today. A Worker would be needed only for HTTP Range (206) on audio; not needed because LabSound fetches whole files. | Not adopted |
| Pages | 500 builds/month, 20k files | builds refused | none | none (Workers Static Assets already chosen, ADR-001) | Not adopted |
| Web Analytics + RUM | free, unsampled ingest, 6-month history; LCP/INP/CLS, path, country, browser, OS, device, referrer | — | none | aggregate page/performance metrics | **Dropped** (ADR-010, 2026-12-21; was ADR-006) |
| Zone / Security analytics, GraphQL | 30–31 days; Free lacks page views/paths in zone analytics | — | none | traffic, cache, errors, security events | **Adopted** (read-only) |
| Cache Rules (10), Compression Rules (10), Transform (10), Single Redirect (10), Bulk Redirect (15 lists, 10k URLs) | — | — | none | 1 redirect rule used | Available. Caching is handled in `_headers`, so no Cache Rule is needed. |
| WAF Free managed ruleset, 5 custom rules, 1 rate-limit rule | — | — | none | static site, no forms or APIs | Managed ruleset on by default; no custom rules (nothing to protect, and they risk blocking crawlers) |
| Early Hints | free | — | none | Astro emits no `Link` preload headers; nothing to hint | Not adopted (re-measure if preload headers are added) |
| Observatory | Free quota **not stated** in the docs | — | — | lab speed tests | Use only if the dashboard shows a free quota; local Playwright covers this (no RUM since ADR-010) |
| D1 / KV / Durable Objects / Workflows | daily row or operation quotas | **errors** (Free/hard) | none | none: personal data must stay local (D1/KV must not hold profiles or results) | Not adopted. Possible future use: a public, anonymous, aggregate experiment config. Needs a Worker, so it counts toward 100k/day. |
| Queues | 10k operations/day | **not stated** | none | none | Not adopted |
| **R2** | 10 GB-month, 1M A / 10M B operations | **bills**; usage is rounded up; no documented fail-closed mode | **subscription + payment method required** | none: static assets (25 MiB per file) suffice | **Rejected.** Never activate. |
| Turnstile | free, unlimited | — | none | no forms | Not adopted (must never gate educational content) |
| Workers AI | 10k Neurons/day | errors on Free | none | **forbidden** for personal audio (inference stays local) | Not adopted |
| AI Gateway | free core | Logpush billed | none | none | Not adopted |
| Workers Logs / Observability | from 2026-12-01: 0.5 GB/day, 7 days; ingestion stops | stops | none | no script, so nothing to log | Not adopted |
| Zero Trust / Access (staging) | 50 seats | unstated beyond 50 | **payment details required at onboarding**, even for Free | protected staging | **Rejected** under the zero-card rule. Use local previews and the draft PR's CI instead. |
| Workers Builds | 3,000 min/month | unstated | none | CI runs on GitHub Actions | Not adopted |

## Cost risk
| Scenario | Effect | Why it costs nothing |
|---|---|---|
| Traffic spike or viral page (×1000) | more static asset requests and bandwidth | static asset requests are free and unlimited; no Worker is invoked |
| Hot-linking of FLAC files | bandwidth only | bandwidth is not billed on Free static assets |
| Abusive crawler | more requests | the same; the WAF Free managed ruleset applies; one rate-limit rule is available if needed (path- and IP-based, never billed) |
| Someone adds a Worker script | misses count toward 100k/day; over the limit returns 1027 (fails closed) | Free plan cannot bill; Workers Paid needs an explicit subscription |
| Accidental activation of R2, Workers Paid or Zero Trust | **could create charges** | **Guard:** no agent may run subscription, checkout or `cf` commands that activate paid products (CLI activation became possible 2026-11-25). Every Codex/Claude prompt carries the zero-cost rule. The API token has no billing scope. |

Expected cost: **$0/month**. Worst case with the current configuration: **$0** (no billable product is enabled).

## Verification (repeat after each infrastructure change)
`node scripts/check-analytics.mjs https://labsound.org` (no analytics runs or reports anywhere) · `curl -sI http://labsound.org/en` → 301 · `curl -s --tls-max 1.1 https://labsound.org` fails · `curl -sI https://www.labsound.org/x` → 301 to the apex · `dig +short DS labsound.org` returns a DS record · response headers: HTML `max-age=0, must-revalidate`, `/_assets/*` immutable, FLAC with no content-encoding.

## Open items
- DNSSEC: **verified 2026-12-01 12:00** — DS `2371 13 2 124C…868E` published (1.1.1.1 and 8.8.8.8 agree); `delv @1.1.1.1 labsound.org A` → fully validated.
- HSTS: enable one week after the HTTPS redirect, with max-age 15552000, no includeSubDomains or preload (Astra to review).
- `manifest.json` cache: was 24 h; now revalidates on `integration` (`_headers` rule detaches the `/audio/*` value). Ships with the next approved deploy.
- RUM EEA/GB/CH exclusion is Cloudflare's Free default. Since ADR-010 the site refuses RUM everywhere, so it no longer matters; run `scripts/check-analytics.mjs` from outside those regions, or the edge's injection is invisible.
