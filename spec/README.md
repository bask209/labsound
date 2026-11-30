# LabSound — Implementation specification

**Working brand:** LabSound · **Candidate domain:** labsound.org (owner to verify and register) · **Languages:** English and Spanish, equal first-class launch support · **License:** Apache-2.0 for original project code · **Hosting:** Cloudflare Free · **Development host:** CPU-only Linux server.

This is an implementation handoff, not an existing application. The documents define requirements, proposed technical choices, experiments and release gates. Proposed choices must be verified by the coding agents. No domain registration, hardware testing, dependency build, or implementation has been performed by the author of this handoff.

## Start here

1. Extract this archive into the project workspace, retaining the folder structure. Read every Markdown file, including the launch prompt and acceptance matrix. Do not treat this folder as the app's source tree unless it is the only existing project content.
2. Start Opus 5.5 as the supervising coding agent using `START_PROMPT.md`. It delegates to Astra 6.2 and Sol 6.2 using the actual supported subagent mechanism. The named model assignments are requested roles, not assumptions about available runtime capabilities.
3. Establish a source-controlled implementation repository and convert requirements to tracked work packages with IDs, owners, dependency edges and acceptance evidence. Maintain the specification as a stable baseline; record deviations in ADRs.
4. Deliver an integrated, working, bilingual vertical slice early, then progressively implement the full scope. Do not stop at a plan, scaffold, mockup, or list of TODOs.

## Reading order

| File | Purpose |
|---|---|
| START_PROMPT.md | Copy-paste instructions for Opus |
| 01_MISSION_AND_CONSTRAINTS.md | Product vision, constraints and priority rules |
| 02_AGENT_ORCHESTRATION.md | Supervisor/subagent ownership, worktrees and reviews |
| 03_PRODUCT_DESIGN_AND_UX.md | Original visual identity, navigation, interaction and design gates |
| 04_BILINGUAL_LOCALIZATION.md | English/Spanish content, localization and discovery |
| 05_MUSEUM_EXHIBITIONS.md | Full interactive curriculum and exhibit requirements |
| 06_AUDIO_ENGINE_AND_FIDELITY.md | Decoder, DSP, playback, DAC diagnostics, native option |
| 07_AUDIO_LAB_AND_ML.md | Import, comparison, alignment, loudness, CPU ML and provenance |
| 08_LISTENING_CHALLENGES.md | ABX, games, samples, results and hearing safety |
| 09_VISUALIZATION_AND_PERFORMANCE.md | Three.js, WebGPU, 2D fallback and resource budgets |
| 10_ARCHITECTURE_AND_CLOUDFLARE.md | System architecture, builds, deployment and free-tier gates |
| 11_SECURITY_LICENSING_OPEN_SCIENCE.md | Privacy, secure parsers, dependency licensing and evidence |
| 12_EXECUTION_AND_ACCEPTANCE.md | Milestones, test strategy and traceable acceptance criteria |
| 13_RESEARCH_REFERENCES.md | Official references and required verification tasks |
| 14_PROJECT_TRACKING_TEMPLATES.md | ADR, work package, progress, test and review templates |

## Normative interpretation

MUST = release requirement; SHOULD = preferred unless documented evidence justifies an alternative; MAY = optional. Release gates apply to features advertised as available. Missing or unverified capabilities must be explicitly labeled. Do not call a placeholder, mocked result, untranslated page, or untested hardware path complete. Native hardware validation and optional companion work are explicitly separate from the browser launch.
