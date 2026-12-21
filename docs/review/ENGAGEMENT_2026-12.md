# Engagement program, December 2026

Owner goal (2026-12-16): engagement on the level of the best consumer apps, achieved ethically (curiosity, instant feedback, mastery, surprise, personal meaning; no dark patterns), privacy-first, everything on the device.

## Process
1. **Research.** 28 researchers (14 Claude Haiku 5.5, 14 GPT 6 Luna with web search), two per angle: TikTok mechanics, first ten seconds, explorables, motivation psychology, audio games, game feel, mobile, viral formats, learning science, measurement, progression, identity, audio-reactive visuals, ethics. An Opus synthesis produced a 44-check audit rubric, 37 ranked ideas and a list of rejected ideas (leaderboards, locked rooms, unsourced "hearing age", early-stopping blind tests, guilt streaks).
2. **Baseline audit.** Astra 6.3 (high effort) drove the production build with Playwright in four lanes (first visit desktop, phone, 12 rooms, games/results/Lab), ~2,200 screenshots.
3. **Build.** Six lanes in parallel (Sol 6.2 medium: first sound, rooms A, rooms B, games; Sonnet 5.5: home/hub/journey, results/share/Lab) on a shared base (on-device passport and practice stores, `Predict` component, per-lane text blocks).
4. **Re-audit.** Codex was switched off by the owner mid-build; two Opus re-audits applied the same rubric. Room scores rose from a mean of 6.3 to 7.3; sound sits in the opening view of every room; first sound 0.05–0.3 s after the press.
5. **Fixes.** Three Sonnet fix lanes closed every must-fix item (quick-demo main-thread freeze, Frequency Universe blank after fallback, Perception practice grading before listening, wording and naming bugs) and the main engagement gaps (site-wide stamp toast with the next room, stamps only for real listening, instant Lossy switching, previous best and share card on every end card).

## What visitors get
- A home sound pad that plays on the first touch, quietly, with a header sound-level control and Mute.
- "Which copy is compressed?": a 6-second demo that hands off to a one-minute game.
- Play-first rooms: one question to guess, the live visual and a big Play control above the fold; the explanation behind "Why?".
- A museum passport (12 stamps earned by real actions, "n of 12", "Continue: next room") and "Pick up where you left off".
- Games in short rounds with explanations, replay of misses, Easy/Normal/Hard, personal bests and an on-device share card; a daily "Sound of the day" with a spoiler-free grid and no streaks.
- My Results led by "Your ears"; the Lab's "Your file in five numbers".

## Storage and privacy
Two new localStorage keys, both on the device only and cleared by Delete all results: `labsound.progress` (rooms stamped and when, last page) and `labsound.practice` (game, score, total, date, level; at most 200 runs). Neither is included in backups. The privacy page (EN/ES) documents both.

Working files (research reports, rubric, audits, screenshots) were kept outside the repository under `.worktrees/prompts/engage/` (audit screenshots and reports in `.worktrees/prompts/engage/audit-out/`).
