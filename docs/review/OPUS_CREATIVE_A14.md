# Opus creative review of the §13 visitor journeys (on integration 094b5ad)

Source: Astra A14's 40 screenshots (`a14-shots/`), EN/ES, Chromium/Firefox, 1440×900 and 390×844, read alongside the A14 route tables. This review judges whether each journey feels designed, guides the visitor, and rewards curiosity. Scientific correctness is A14's job and is not repeated here.

## What works
- **Depth switch (Explore / Understand / Investigate).** It is the right idea and reads clearly at both widths. Novices are never pushed into equations, and experts find the parameters one click away.
- **Guided journeys.** Named lines, a stop count, a time estimate and one primary action. The transit-map metaphor is distinctive and carries through the atlas.
- **Loudness Illusion reveal.** The headline states what changed in one sentence, then gives the control round and an honest limit ("an individual demonstration, not a scientific finding"). This is the tone the whole museum should have.
- **Lab comparison inspector.** Alignment, level match and difference level are large, with units and the method beneath each. An expert can verify them, and a novice can read them.
- **Safety copy.** Short and present at the point of action ("Sound starts quiet…"), not buried in a policy.

## Polish items (enhancements, not blockers)

| # | Where | Observation | Direction |
| --- | --- | --- | --- |
| C1 | Atlas, 1440 | Station labels render in pale grey and look disabled. The map is the museum's signature image, and its words should not look unavailable. | Full-contrast labels (≥ 4.5:1). Show the hover/selected state with the line colour, not by dimming the rest. |
| C2 | Loudness room "Measure this recording", 1440 | Six cards in one row. The display-size numerals wrap and clip ("−14.3 LUFS" loses its unit). | Use a 3×2 grid at desktop, or a smaller numeral with the unit set lighter beside it. Never clip a unit. |
| C3 | Open Science model cards, 390 | The metrics table breaks headings mid-word ("Precisio/n", "Meth/od", "Ship/ped"). | Give the table a captioned scroll region, or turn each method into a stacked card at narrow widths. Do not hyphenate inside words. |
| C4 | Header with "Stop all sound" visible | The stop button appears while audio plays and pushes the nav. With the longer Spanish labels this is a likely cause of A14's 108 px desktop overflow on the ES Frequency Hunter. | Reserve the button's space or move it into the toolbar cluster so the nav does not reflow mid-session. |
| C5 | Journey preview, 390 | The connector dashes between stops sit indented like stray bullets once the steps stack. | At narrow widths, draw a vertical line connecting the numbered stops, as on a transit map. |
| C6 | Frequency Hunter result | The result is correct but flat. It shows two numbers and a duplicate "169 ¢" line, and the slider has no scale. | Show the target and the guess on one log-frequency strip with the gap in cents, signed. Remove the duplicate line. Label the slider ends. |

## Verdict
The journeys are coherent and the visual identity holds across rooms, locales and widths. Nothing above blocks release. C1 to C4 should land with Sol's A14 layout package (`wp/sol-a14ux`) or immediately after it. C5 and C6 are worthwhile polish for the same pass.
