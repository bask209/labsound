# ADR-002 · Visual direction: "Gallery of signals"

- **Date / status / owner:** 2026-11-30 · Accepted · Opus 5.5.
- **Evidence:** three working prototypes in `docs/design/prototypes/` (`a-planetarium.html`, `b-gallery.html`, `c-laboratory.html`), each with a live computed Fourier signal, screenshotted at 390 and 1366 px (`docs/design/prototypes/shots/`).

| Direction | Strengths | Problems found in screenshots |
|---|---|---|
| A · Scientific planetarium (night sky, serif display, glowing traces) | Atmospheric, calm | Dark everywhere (spec 03 warns against it); glow harms measurement legibility; generic "space" feel |
| **B · Contemporary design museum** (gallery-white walls, a saturated wall colour per room, grotesque display type) | Strong, original wayfinding; hero is a live instrument; legible in light and dark; room colours carry meaning | 51 px horizontal overflow at 390 px (fixed in the build) |
| C · Expressive audiovisual lab (graph paper, phosphor scope, offset-shadow boxes) | Playful, "instrumental" | Neo-brutalist boxes read as a current template; graph paper everywhere is noisy |

## Decision
B, borrowing A's restraint for the dark "night gallery" theme and C's instrument honesty for measurement plots only.
- Type: Bricolage Grotesque (display, variable width/optical size) + Atkinson Hyperlegible Next (text, designed for legibility; full Spanish coverage). Both OFL-1.1, self-hosted.
- Each room owns a wall colour (`--room-*`, white text ≥ 4.5:1). Data colours come from a separate Okabe–Ito-derived palette so decorative colour never encodes data. Spectrograms use a perceptually ordered viridis-like map with legends.
- One orchestrated motion element per page at most (the phasor machine), pausable, static under reduced motion.
