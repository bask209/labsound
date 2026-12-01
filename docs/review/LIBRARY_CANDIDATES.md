# Real-recording candidates (research 2026-11-30, NOT imported)

Licence status as read on each page by a research agent (Commons API page source / Freesound licence box). **Nothing is imported until Astra's licence audit and the owner's OK.** Freesound originals need a free login to download (owner or manual step).

| Slot | Recording | Source | Format | Licence on page | Caveat | Conf. |
|---|---|---|---|---|---|---|
| Piano | Bach, Art of Fugue Contrapunctus 1 — Kimiko Ishizaka | commons: File:Kimiko_Ishizaka_-_J.S._Bach,_The_Art_of_Fugue,_BWV_1080_-_01_Contrapunctus_1.flac | FLAC 96k/24 | CC0 (Libre Art of the Fugue) | — | HIGH |
| Harpsichord | Scarlatti K10 — D. J. Stith | commons: File:Domenico_Scarlatti_Sonata_K10.wav | WAV 44.1k/16 | self CC0 | uploader = performer not explicit | HIGH |
| Guitar | Spanish guitar chords 08 — Wilfredor | commons: File:Audio_files_of_spanish_guitar_chords_08.wav | WAV 96k/24 | self CC0 | chords, not a piece | HIGH |
| Guitar alt | 12-string tune — Johnmode | freesound 827095 | WAV 48k/24 | CC0 | phone mic | HIGH |
| Drums | Drum Solo — lighteningjimmy88 | freesound 486145 | WAV 48k/24 | CC0 | kit type unstated | HIGH |
| Drums alt | 145-groove1 — zanderrradical | freesound 673994 | WAV 44.1k/16 | CC0 | 16 s | HIGH |
| Speech | Angelien Eijsink voice (nl) | commons: File:Angelien_Eijsink_-_voice_-_nl_-_short.flac | FLAC 48k/16 mono | self CC0 | identifiable person | HIGH |
| Orchestra | Mozart Figaro Overture — Musopen Symphony | commons: File:Mozart_-_Le_nozze_di_Figaro,_K492_-_Overture_(Musopen_Symphony).flac | FLAC 48k/24 | recording PD-author Musopen | — | HIGH |
| Strings | Suk Meditation Op. 35a — Musopen String Quartet | commons (Musopen) | FLAC 48k/24 | recording PD-author Musopen | — | HIGH |
| Brass | Trumpet 02 (Figaro session stem) | commons: File:Trumpet_02.wav | WAV 96k/24 mono | CC0 (archive.org item CC0) | stem with bleed | HIGH |
| Woodwind | sax solo dry — DieRechnug | freesound 607303 | WAV 96k/24 mono | CC0 | — | HIGH |
| Jazz-ish | Revolution Void — As We May Think | commons: File:Revolution_Void_-_As_We_May_Think.flac | FLAC 44.1k/16 | **CC BY 3.0** (attribution) | nu-jazz, partly programmed | HIGH |
| Electronic | Xedone — Inter Album Track 1 | commons: File:Inter_Album_-_Track_1.flac | FLAC 48k/24 | self CC0 | — | HIGH |
| Castanet | Jarred Gibb — Castanet | freesound 263882 | WAV 48k/24 | CC0 | toy | HIGH |
| Hand drums | Rollo145 — DrumGroup 1 | freesound 320557 | WAV 44.1k/16 | CC0 | third-party group | MED-HIGH |
| Dense/metal | bainmack — Metal_Song_Short15 | freesound 614732 | WAV 44.1k/16 | CC0 | virtual bass/drums; −0.1 dBTP | HIGH |
| Rain | Extemporalist — Urban Street on a Rainy Afternoon | commons: File:Urban_Street_on_a_Rainy_Afternoon.flac | FLAC 48k/16 | self CC0 | — | HIGH |
| Applause | Bansemer — Large crowd applause | freesound 160493 | WAV 48k/16 | CC0 | — | HIGH |

Medium/held: Tuvan vocal (song rights unclear), Ehved singing (thin provenance), kirmm church choir (performer/composition rights). Share-alike only: Claude Reid "Acoustic Jazz Quartet no1" (CC BY-SA 4.0, kept out). Rejected: 17 candidates (synthetic/MIDI/AI-generated, MP3-sourced, unclear pages, too short). Gaps: no real acoustic jazz combo or full acoustic rock band under CC0/CC BY.

Pipeline plan: 12–15 s excerpt at a musically clean boundary, resample to 48 kHz with SoX/FFmpeg (documented), 24-bit FLAC master, same 7 encodes, manifest entry with source URL, licence, attribution text and SHA-256 of the downloaded original.

## Local training copy (2026-11-30)
`scripts/fetch-real-dataset.py` fetched 9 high-confidence Commons items (first 12 MB each, HTTP Range; up to 60 s decoded to 48 kHz/24-bit FLAC) into the git-ignored `fixtures/datasets/real/` with `MANIFEST.json` (URL, licence, author, SHA-256, ffmpeg command). Purpose: **local ML training/evaluation only**. Nothing is published until Astra's licence audit and the owner approve. Freesound items need a login and were not fetched.
