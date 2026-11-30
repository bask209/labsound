# Contributing to LabSound

Thank you for helping. A few rules keep LabSound trustworthy:

1. **English and Spanish together.** Every user-visible string lives in `src/lib/i18n/en.ts` and `es.ts` (or a bilingual content module). `npm run check:i18n` must pass. Write Spanish as natural, neutral Latin American Spanish, not a literal translation.
2. **No fake results.** Scientific numbers shown in the UI must be computed from real data. Simulations are labelled as such. Test expectations come from independent sources (closed form, NumPy/SciPy, FFmpeg), never from the code under test, and tolerances are set before the run. Never update golden fixtures to hide a regression.
3. **Privacy.** No network requests carrying user data, no analytics, no third-party assets.
4. **Don't advertise unfinished work.** A room or feature is added to `LIVE_ROUTES` only when it is interactive, tested and complete in both languages.
5. Run `npx tsc -p tsconfig.json`, `npm test`, `npm run build` and `npm run test:e2e` before opening a pull request.

By contributing you agree that your contributions are licensed under the Apache License 2.0.
