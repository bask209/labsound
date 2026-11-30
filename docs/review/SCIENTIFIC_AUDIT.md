# Scientific audit log (review 2026-11-30)

Opus findings below are self-audits of the experience layer; Astra's independent audit (Codex window 19:16) is appended when available and takes precedence.

| # | Claim / location | Finding | Evidence | Status |
|---|---|---|---|---|
| S-1 | Frequency Universe, Investigate (en/es): "noise reads lower than its RMS level by 10·log10(ENBW·N/2)" | **Wrong.** Correct offset is 10·log10(N/(2·ENBW)) relative to the sine-referenced RMS level 10·log10(2σ²) (derivation: E\|X_k\|² = σ²Σw², amplitude reading² = 4σ²·ENBW/N). The published formula overstated the offset by 10·log10(ENBW²)≈3.5 dB for Hann and had the wrong functional form. | `tests/unit/noise-reading.test.ts` (Gaussian noise, 400 frames, Hann & rectangular, agreement to 0.05 dB) | Fixed on `integration` (not yet deployed) |
| S-2 | Room colour pairs | Regression: a `:root` fallback overrode every room's colour pair, so rooms rendered in ultraviolet with possibly wrong text pairing | visual review | Fixed on `integration` |
| S-3 | "Spot the compressed version": ladder "each level uses a higher bitrate" | True as stated; does not claim difficulty ordering (spec 08 forbids a universal bitrate hierarchy) | content review | OK |
| S-4 | Lossy room residual ≈ −10.7 dB (jazz-trio mp3-128) | Plausibility not yet independently verified (integer-only alignment may inflate residual for sub-sample offsets) | assigned to Astra | Open |
| S-5 | Spectral-difference view clamps both spectrograms at −120 dB before subtracting | Caption now states the floor and that 0 dB there means "no information" (EN/ES) | code review | Fixed on `integration` |
| S-6 | Homepage hero "Spectrum" view caption | Initially stated "height = amplitude"; bars are drawn on a √ display scale. Caption now states the scale (EN/ES). | code review | Fixed on `integration` |
