# Bilingual review (2026-11-30)

Method: an independent Claude reviewer (general-purpose subagent, Latin American Spanish technical editor brief) read `en.ts`/`es.ts`, privacy, guides and method cards. It compared meaning, not just key parity, and did not edit anything. Opus applied the fixes.

## Result
- Key parity: 1105 messages, matching keys and placeholders (`npm run check:i18n`).
- Typography: clean (« », ¿ ¡, decimal comma, spaced %).
- **Fixed meaning errors:**
  - `pad.s3` used "más aguda" (higher pitch) for a wave shape getting sharper.
  - "amplitud" was used for stereo width; it now reads "anchura".
  - `abx.nextLossy` used "Ve" (go) for "See".
  - `games.codecTip` said "pocas tasas de bits" instead of "tasas de bits bajas".
  - `fourier.investigate` shifted meaning around fs/2.
  - The privacy text "No se guarda nada" claimed more than the English.
  - `field.destructive` "desfasadas" was weaker than "out of step" for cancellation.
- **Terminology unified:** parlante (not altavoz), audífonos (not auriculares), sonoridad for loudness, "reflexiones" (not "reflejos") in acoustics.
- **Ambiguities removed:**
  - "grabación de muestra" became "grabación de ejemplo", since "muestra" is also a PCM sample.
  - "medio" vs mid signal.
  - "en silencio" became "sin avisar".
- **English corrected too:** `pad.win` said "every sound" and now says "every repeating sound" (Fourier series apply to periodic signals).

## Still open
- An iOS device check of the "Ajuste de volumen" label (Apple's Spanish name for Sound Check).
- A native-speaker pass on older long-form content (science.ts, glossary) beyond the sampled checks.
