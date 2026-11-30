# 14 — Tracking templates

Create implementation copies in the repository. Keep the handoff archive unchanged; decisions and evidence evolve separately.

## Work package

- ID / milestone / linked requirement and acceptance IDs:
- Owner / actual model / reviewer:
- Base commit / branch / worktree / writable paths:
- Objective and scope exclusions:
- Inputs and dependency contracts:
- Resource budget (CPU, RAM, disk, concurrency):
- Implementation and test commands:
- Expected artifacts and acceptance thresholds:
- Actual result / commit / evidence paths:
- Known failures, limitations and reviewer decision:

## ADR

- ID, date, status, decision owner:
- Problem and hard constraints:
- Options and tradeoffs:
- Evidence and source versions:
- Chosen option and rationale:
- Consequences / migration / rollback:
- Validation criteria and unresolved issues:

## Status (owner-facing)

- Current milestone and most recent integration commit:
- Shipped and verified (link evidence):
- In progress (owner and remaining work):
- Next work packages and dependencies:
- Failed/blocked tests and mitigations:
- Scientific validation summary:
- EN/ES content coverage:
- Visual/accessibility findings:
- Model performance and resource use:
- Cloudflare asset count/largest sizes and verified limits:
- Hardware/browser validation status (simulated vs physical):
- Security/license issues:
- Owner decisions required (domain, public deployment, optional hardware/companion):

## Scientific fixture/test record

ID, claim, independent reference, source provenance/checksum, exact input/parameters/units, expected value/tolerance fixed before implementation, command, CPU and accelerated result, difference, pass/fail, hardware/browser/compiler versions, method limitations, reviewer. Keep failed outputs; never silently update golden values to hide regression.

## Model card

Version, intended use, forbidden interpretations, architecture/features, CPU training commands/seed/hardware/time/RAM, source manifest and license, split strategy, class balance, baseline, holdout metrics with uncertainty, calibration/abstention, failure modes/OOD, inference precision/latency/asset size, browser agreement, license/weight checksum, reviewer. Include bilingual public summary.

## Audio sample manifest

Clip ID, source URL/author/recording rights/license/attribution, source checksum, native rate/depth/layout, excerpt interval, encoding commands/versions/options, delay/padding handling, variant checksum/size, decoded metadata, loudness/peaks/gain, suitability notes. No private audio.

## Visual review

Route, locale, viewport, theme, state, screenshot path, interaction recording if available, rendering backend, hierarchy/originality/typography/spacing/clarity/focus/reduced motion, clipping/overflow, graph correctness, audio continuity, problems and fix commit, reviewers. No fake screenshots as implementation evidence.

## Release gate matrix

ID (AC-01 through AC-28), feature/release scope, status PASS/FAIL/BLOCKED/NOT APPLICABLE, evidence paths and commands, owner, independent reviewer, limitations and mitigation, owner approval if needed. If scope excluded, do not advertise it.
