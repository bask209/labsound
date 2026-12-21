# ADR-010: No analytics script on any page

Status: accepted 2026-12-21. Supersedes ADR-006 (Cloudflare Web Analytics with a narrow CSP exception) and ADR-007 (route isolation). Authority: owner request of 2026-12-21 to research, debate and apply the best fix; the owner's non-negotiable rule in OD-2026-11-30 §4 (listening-test answers and results are never transmitted to anyone, Cloudflare analytics included).

## Context
ADR-007 let the Cloudflare beacon run on an allowlist of "public" pages, defined as pages that show no audio, answers, results, hearing or equipment data. Perception and the Loudness Illusion left the allowlist for showing a visitor's marks, choices and score.

The December 2026 engagement redesign (PR #9) broke that definition on allowlisted pages:
- the challenges index shows **saved personal best scores** (`src/views/Challenges.astro`, filled by `src/scripts/shell.ts`);
- the home page and the challenges index run "Which copy is compressed?", a listening guess with a right/wrong verdict in the page;
- museum rooms show Predict guesses and verdicts and write passport stamps; the home page and museum hub show the passport and the last room visited;
- shell code on content pages reads `labsound.practice` and `labsound.progress` (the museum hub suggests the next unstamped room).

The privacy page's statement that analytics pages "show none of your audio or results" had become false.

## Research and debate (2026-12-21)
Two independent reviewers (Codex Sol 6.2 medium and Astra 6.3 high, read-only, web search) answered a shared brief, then critiqued each other's answer. Both recommended this option in both rounds. The lead checked the deciding facts in Cloudflare's docs:
- `Cache-Control: public, no-transform` stops automatic injection, but it also stops Cloudflare compressing the response. Estimated from built LabSound HTML (local Brotli/zstd): 40–112 KB raw against 12–23 KB compressed, so roughly 27–90 KB more per page view. Rejected.
- Web Analytics path rules: **0 on Free** (ADR-007 option C is not available). Configuration Rules (10 on Free) offer "Disable Real User Monitoring (RUM)" per path, which is still a dashboard change.
- Cloudflare states that the beacon reads no cookies or storage. It collects page URL, referrer, timings and Web Vitals, including CSS selectors of attributed elements. The selector algorithm (web-vitals `getSelector`: tag, id, classes) does not include `data-verdict`, `aria-pressed` or `data-qc-guess`, so no transmission of answers is demonstrated. The exposure is that a third-party script runs with the page's privileges where answers and scores are present and stored. Its behaviour is a vendor statement, not a browser-enforced boundary.
- A smaller allowlist (reading pages only) was rejected. It still runs the script on the same origin as stored results, and keeps analytics only on pages that say little about how LabSound is used.

## Decision
- The page CSP allows no third-party script on any page. `src/lib/analytics-policy.ts` is deleted, and `Base.astro` no longer adds the beacon source.
- If Cloudflare's edge still injects the beacon, the browser refuses it everywhere and nothing is reported. This is fail-closed and needs no infrastructure change.
- **Owner action (dashboard, optional hygiene):** Cloudflare dashboard → Analytics & Logs → Web Analytics → labsound.org → Manage site → Disable → Update. This stops the injection and the console CSP message on every page. Speed → Observatory RUM uses the same Web Analytics site, so nothing else needs switching off.
- Not done: no `no-transform` (compression cost), no manual snippet, and no widening of `connect-src` or `script-src`.

## Consequences
- No page-view or Core Web Vitals data. Cloudflare's Free zone analytics still gives aggregate requests, bandwidth, visitors and countries, without page paths.
- The privacy page (EN/ES) says LabSound runs no analytics script, and explains why.
- e2e: the network audit has no exceptions. One test requires every route (EN/ES, plus the 404 page) to have a `script-src` with no external source. Another injects the beacon on 19 pages, public and private, and requires a CSP refusal, zero execution and zero `/cdn-cgi/rum` requests.
- `scripts/check-analytics.mjs` now verifies a sample of production pages (status, CSP tokens, no delivery or report after navigating away, a synthetic Lab analysis): no analytics ran or reported anywhere. It also reports whether the edge still injects (that is, the dashboard switch is still pending).

Rollback: re-adding analytics is a new owner decision. It must first resolve the stored-results exposure by moving private workflows and stored results to a separate origin (ADR-007 option D). Keeping personal state off analytics pages alone is not enough, because same-origin storage stays readable.
