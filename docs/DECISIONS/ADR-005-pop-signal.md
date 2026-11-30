# ADR-005 · Visual direction v2: "Pop signal" (supersedes ADR-002 visuals)

- **Date / status / owner:** 2026-11-30 · Accepted · Opus 5.5, after owner feedback: the "gallery" design and previews looked bad, not modern or pop enough (spec 03 asks for exceptional, original, fun design).
- **What failed in v1:** muted greys, thin hierarchy, flat square walls, a hero that read as a utility; OG previews were a plain split layout.

## Decision
- **Palette:** ultraviolet-mist base `#F4F1FF`, deep violet ink `#1A0B47`, saturated pop accents (ultraviolet `#5B2EFF`, pink `#FF3D8B`, lemon `#FFE14D`, mint `#14E0B0`, tangerine `#FF7A1A`, sky `#38A8FF`, coral, lilac, bubblegum, teal). Each room has a **colour pair** (`--room` / `--room-fg`) with ≥ 4.5:1 text contrast — ink text on light pops, white on dark ones. Data plots keep the separate Okabe–Ito palette, so decorative colour never encodes data.
- **Type:** Unbounded (wide, rounded display) + Onest (text). OFL-1.1, self-hosted.
- **Signature:** full-bleed ultraviolet hero whose live Fourier instrument draws the summed wave over a "harmonic skyline" (one coloured bar per harmonic, true 4/(πn) law, sqrt display scale stated in code). Rooms are a bento grid of colour tiles with **generative artwork computed from each room's own mathematics** (beat envelope, phasors, 1-bit sigma–delta stream, Lissajous vectorscope…), rendered at build time as static SVG.
- **Shape:** radii by hierarchy — pills for controls, 22 px panels, 30 px tiles; rotated "sticker" pills for promises.
- **Previews:** OG images regenerated in the same style (`scripts/build-og.mjs`).

## Validation
Screenshots at 390/1366 px in EN/ES, light and dark; full axe WCAG 2.2 AA suite (34 scans) and overflow sweep pass after the change.
