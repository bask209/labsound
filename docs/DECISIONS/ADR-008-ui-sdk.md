# ADR-008: Vercel Labs UI SDK — defer production adoption

Status: accepted (Opus, 2026-12-03) · Evidence: Sol, `wp/uisdk-eval` (`docs/review/uisdk-eval/REPORT.md`, `results.json`) · Addendum §2–3

## Context
The phase-3 addendum asked whether `@ui-sdk/core`, `@ui-sdk/web` and `@ui-sdk/react` (0.1.0-beta.23, Apache-2.0) should power the Lab's professional workspace: resizable panels, a spectrogram viewport with pan, zoom, selection and coordinates, and typeahead pickers. Constraints: no Next.js, no Vercel hosting, no SSR requirement, no rewrite around a beta.

Sol built the same three interactions three ways in an isolated worktree with its own `node_modules`: D native Preact, B SDK Web Components, C SDK React parts through `preact/compat`. All three use LabSound's decoder, STFT, coordinate helpers, `PlaybackEngine` and Pop Signal tokens. The skill installer was reviewed before it ran and was installed only in that worktree.

## Evidence (headless Linux, 1280×900, 10 trials per browser)
| | D native | B Web Components | C React compat |
|---|---:|---:|---:|
| Eager JS (gzip) | 16.5 KB | 79.2 KB (+62.7) | 77.4 KB (+60.9) |
| Mount, Chromium / Firefox (median ms) | 56 / 96 | 77 / 124 | 71 / 111 |
| Picker key response, Chromium (ms) | 2.1 | 2.5 | 4.75 |
| Drag frame interval | 16.7 | 16.7 | 16.7 |
| Engine underruns under 10 s of interaction | 0 | 0 | 0 |
| Astro prerender (static HTML) | yes | yes | **fails** (`react` unresolved); client-only |

- Chromium axe found no violations in 5 states. Firefox axe crashed in every scan and WebKit could not launch on this host, so neither is verified.
- Coordinates (s, Hz, log floor at 20 Hz) were checked against closed forms at 1–8× zoom, plus browser pointer-to-readout checks.
- The SDK's `createSelection` and `createLasso` work on item keys, not continuous scientific rectangles, so the selection geometry stays LabSound code in every variant.
- `createAgent` permits unmarked actions by default, which is too permissive here. The test bridge used its own allowlist, redaction markers and WebMCP denial, and appears in zero production files across 159 scanned files.

## Decision
**Defer** production adoption, for the following reasons:
1. The native version does all three jobs at roughly a quarter of the startup JavaScript, mounts faster and needs no new concepts.
2. The SDK would own only gesture state. Bounds, keyboard behaviour, persistence, selection geometry and rendering remain LabSound's.
3. The React path cannot prerender in our static build, and the Web Components path adds registration and event glue.
4. Version 0.1.0-beta has no changelog in the package, so upgrade churn cannot be estimated.

The professional Lab workspace (§6) will be built from prototype D, native Preact, using the coordinate helpers and tests Sol wrote for this evaluation.

**Agent UI testing (§3):** the snapshot/query/act bridge may be used only in development, behind Astro dev plus an explicit opt-in flag. It needs a deny-by-default action allowlist and `data-agent-secret`/`data-agent-hidden` on anything private, and it uses synthetic fixtures only. No WebMCP registration, no production bridge, no remote LLM. It is not merged now: the existing Playwright suite already covers the same paths.

## Revisit when
- A picker needs a custom, styleable popup with typeahead that native `<select>` cannot give accessibly.
- Or the SDK reaches a stable 1.x with a changelog, an SSR-safe Preact path and verified Firefox and WebKit accessibility.

A future trial must pin the version and rerun the keyboard, focus, coordinate and axe checks, and add the SDK's Apache licence texts to the generated notices.

## Rollback
Nothing ships, so there is nothing to roll back. `wp/uisdk-eval` stays as the reference implementation and harness.
