# 02 — Agent orchestration and execution

## Ownership and model hierarchy

**Opus 5.5 is the top-level supervisor and actual integrator**, not a worker reporting to Astra. Opus directly calls Astra 6.2 and Sol 6.2 as subagents using the environment's supported mechanism. Do not invoke a model name merely in prose and claim execution. Verify actual model IDs/availability. If unavailable, state the mismatch and carry on using available capabilities.

| Role | Primary ownership | Required review |
|---|---|---|
| Opus 5.5 | Product, navigation, design tokens, UI, exhibition storytelling, localization, final integration, screenshots | Astra reviews coherence/science; Sol reviews performance and playback interactions |
| Astra 6.2 | Architecture, contracts, scientific methods, independent numerical/statistical test cases, risk/ADR reviews, release verification | Sol reviews implementation feasibility; Opus accepts architectural decisions |
| Sol 6.2 | Decode, DSP, playback, sync, loudness, ML, GPU computation, build/CI and deployment | Astra independently audits scientific results; Opus reviews UX-facing behavior |

## Operating model

1. Opus inventories repository, host CPU/RAM/disk, tools, existing branches and dirty state. Do not overwrite unrelated work or assume fixed host capacity. Choose build concurrency, worker counts and ML budgets based on actual host constraints. Prefer incremental caches; put bulky generated audio/model artifacts in ignored build directories; never commit private files.
2. Astra produces initial ADRs, interfaces and test invariants; Opus produces parallel creative prototypes; Sol probes codec builds, output routing, precision, CPU ML and static asset caps. All three converge on one versioned shared interface before concurrent integration.
3. Use per-task worktrees/branches where supported. Specify base commit, writable paths, read-only interfaces, acceptance criteria, expected artifacts and resource budget. Only one writer owns shared lockfiles, routing contracts and release configuration at a time. Do not use destructive git commands or force-push.
4. Agents deliver commit hashes/diffs, command output, screenshots and failure logs, not self-assigned success labels. Opus merges or cherry-picks after review, resolving conflicts explicitly. Preserve failure evidence. Run integration tests after each merge.
5. Cross-review: author cannot be sole approver. Astra defines independent golden fixtures before Sol's results; Sol measures GPU/WASM and UI performance; Opus reviews actual bilingual screenshots and interactions. For specialist gaps, use documented sources and independent open reference implementations.
6. Work in bounded vertical slices; avoid lengthy agent debates and redundant planning. Ask owner only for material unresolved product decisions, cost, registration, public deployment, hardware or irreversible actions. Record decisions made autonomously.

## Suggested work packages

| ID | Owner | Output | Dependencies |
|---|---|---|---|
| WP-A | Astra | Scientific definitions, contracts, reference fixtures, ADRs | inventory |
| WP-D | Opus | Three design directions, bilingual prototypes, navigation | inventory |
| WP-E | Sol | codec, audio engine, routing and Cloudflare size probes | inventory |
| WP-I | Opus | locale routing, dictionaries, content schema, design system | WP-D, WP-A |
| WP-V | Opus + Sol, split by scene/compute packages | real-data visualization, 2D fallback | WP-A, WP-E |
| WP-L | Sol | reference decode, DSP, sync and loudness | WP-A, WP-E |
| WP-B | Opus + Sol, split UI/state engine | ABX and casual challenges | WP-I, WP-L |
| WP-M | Sol | trained model, held-out validation, browser inference | WP-L |
| WP-X | Opus | bilingual museum rooms, interactions, glossary | WP-I, WP-V |
| WP-R | Astra then Opus | audits and release decision | integrated milestones |

Maintain `docs/STATUS.md`, `docs/TRACEABILITY.md`, `docs/DECISIONS/`, `docs/RESEARCH.md` and `docs/RELEASE_GATES.md`. Use templates in file 14. Supervisor must make the current work and remaining scope visible. Never treat hardware simulation as physical verification.
