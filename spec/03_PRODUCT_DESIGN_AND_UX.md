# 03 — Product design and UX

## Creative mandate

Do not create a generic SaaS/admin dashboard, collection of identical cards, engineering utility from 1998, stock-photo template, or gimmicky full-screen game that prevents ordinary navigation. Create an original visual language inspired by contemporary museums, editorial interactive essays and music experiences. Study Apple product storytelling, Spotify, Brilliant, The Pudding, Bartosz Ciechanowski, Nicky Case, Chrome Music Lab, Google Arts & Culture and creative Three.js sites; do not copy. Reference sources in file 13.

Opus must prototype three genuinely distinct design directions (scientific planetarium; contemporary design museum; expressive audiovisual laboratory). For each, render a homepage, exhibit, challenge, Audio Lab, audio settings and mobile navigation in actual HTML/CSS or working prototype. Compare navigation comprehension, editorial typography, motion, contrast, usability, originality, English/Spanish expansion and performance. Pick one, record why, and iterate. Avoid endless concept work; get an integrated prototype early.

## Brand and design system

LabSound is a working identity. Provide scalable vector symbol/logotype, favicon, local/open licensed typefaces, configurable brand/domain, distinctive scientific color palette, light/dark themes, exhibition-specific accents, meaningful motion language, visual rhythm, typography for editorial and measurement contexts, spacing tokens, charts, focus/error/loading/empty states. Colors must not be the sole indicator of signal identity or correctness. Use responsive layouts and restrained transitions. Data-driven art may be expressive; measurement views must be accurate. Never autoplay sound. Do not make every page dark simply because it concerns audio.

## Primary navigation

| English | Español | Purpose |
|---|---|---|
| Discover | Descubre | Curated entry, questions, interactive preview |
| Museum | Museo | Exhibition rooms and interconnected lessons |
| Challenges | Retos | Casual games and formal listening tests |
| Audio Lab | Laboratorio de audio | Import and analyze, from novice to expert |
| Your Hearing | Tu audición | Non-clinical perception experiments |
| My Results | Mis resultados | Local history and equipment profiles |
| Audio Quality | Calidad de audio | Output route and diagnostics |
| Open Science | Ciencia abierta | Methodology, code, limitations, references |

Provide direct URLs, conventional menus and mobile navigation, breadcrumbs for exhibitions, language switch, settings and keyboard shortcuts. Optional immersive mode may guide camera transitions; visible exit/reset and no forced first-person controls. The normal navigation always remains available.

## Experience flows

- First visit: compelling hero derived from real synthetic or curated signal; three obvious CTAs (Challenge your ears / Explore museum / Analyze your music). Immediate no-upload interactive preview. Explain that audio stays on device and all features are free. Initial assets lightweight; no GPU/codec/model download until needed.
- Beginner: select a question, see a short explanation, manipulate a control, observe/hear results, discover why, optionally drill deeper. Clear first action, reversible controls, reset, useful next destination.
- Challenge: choose example or personal file, choose casual or formal, configure comfortable volume/output, run test with clear A/B/X controls, reveal results and explanation after test. No visual confound during formal trials.
- Audio Lab: choose prepared sample, convert one file, or compare multiple files. Inspect sources, choose intervals, show progress, align, review adjustments and suitability, explore graphs, listen, export. Never expose all advanced controls at once.
- Expert: reveal parameters, equations, raw samples, units, algorithms and references. Every result links to provenance and method. Export CSV/JSON with metadata and optional image export. Scientific detail remains beautifully presented.

## Design of each screen

Museum room: full-width expressive introduction, clear question, interactive focal point, controls near results, guided experiment, explanation and expert drawer, related exhibits. Audio Lab: on desktop, coordinated signal panels, dockable details/settings, persistent playback/selection; on mobile, stacked or tabbed linked views with sticky compact transport. Challenge: uncluttered, calm, fast playback switching, large controls, clear progress, no visual clues. Results: celebrate completion, not hearing superiority; explain statistical evidence, show conditions and next experiments. Audio Quality Center: distinguish verified and unverified settings, short instructions per OS, actual output device where supported. Errors: actionable, localized, never expose stack traces to users.

## Progressive disclosure

Global optional preference plus per-exhibit control: Explore / Explora (intuitive); Understand / Comprende (technical concepts); Investigate / Investiga (math, code, parameters, source data, limitations). Use the same scientific state for all three; no contradictory results. User can move freely without losing state. Define all abbreviations with contextual tooltips and glossary. Graphs identify axes, units, legends, reference levels, interpretation and what cannot be concluded.

## UI acceptance

WCAG 2.2 AA target, keyboard, touch, screen reader, focus, semantic controls, reduced motion, 2D alternatives, no audio-only instructions. Respect user language and theme. At 390, 768, 1366 and 1920 CSS pixels, capture screenshots in EN and ES (both themes for representative and risk-sensitive views). No clipping, dead buttons, broken focus, text overflow or horizontal page scroll. Test actual flows, not screenshots alone. Review loading, failure, offline, unsupported format/GPU and memory pressure. Opus must visually inspect actual output and document corrections. Astra reviews educational rigor; Sol reviews render cost. Do not declare design finished just because it compiles.
