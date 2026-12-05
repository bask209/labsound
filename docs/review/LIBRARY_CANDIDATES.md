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

## Phase 3 research (2026-12-02) and selection

Second research pass (Claude research agent): licences checked on BOTH the Commons API and the page wikitext (two files show "Public domain" in the API while the performance is CC BY-SA — rejected), Freesound sound pages, archive.org item metadata. No audio downloaded during research. The nine original Commons candidates were re-verified live by Opus via the API the same day (7 × CC0, Musopen Figaro PD, Revolution Void CC BY 3.0).

**Selection rule:** a library master must come from a lossless original (a lossy source would contaminate every lossless-vs-lossy comparison). Lossy-only finds are recorded but not used as masters. Historical lossless transfers are welcome as *naturally band-limited* examples and ML hard negatives.

| Use | Recording | Source | Original | Licence / PD basis | Notes |
|---|---|---|---|---|---|
| Library | Bach, Violin Sonata 1 BWV 1001 Adagio (unnamed violinist, 2014) | archive.org/details/Bach1stViolinSonata_092014 | raw multi-mic AIFF 96 kHz/24-bit | CC0 (archive.org licenseurl + Commons) | performer unnamed; uploader appears to be the engineer → Astra check |
| Library | Musopen Figaro session — Flute 02 L stem | commons File:Flute_02_L.wav | WAV hi-res | CC0 + {{Musopen}} | stem: rests/bleed |
| Library (historical) | Arturo de Nava — "Tango de los negros", Victor 62206, Buenos Aires 1907 | commons File:PDP-UY_-_Arturo_de_Nava…f87.flac | FLAC hi-res transfer | PD-US-record-expired + PD-AR-Music; composition PD-old | 78 rpm band-limited, Spanish-language |
| Library (historical) | Helen Clark & Joe Belmont — "On an Afternoon in June", Victor 17488, 1913 | commons (Library of Congress National Jukebox) | WAV 44.1/16 | PD-US-record-expired; composition PD (composer d. 1949) | female voice + whistling |
| Library (owner login) | Charango improv — Bmangelo | freesound 466485 | WAV 44.1/24 | CC0 | quiet; Freesound login needed |
| Library (owner login) | Cajón ramble — FluorescentCampground | freesound 340166 | WAV 48/24 | CC0 | Freesound login needed |
| ML only / sealed test | Bach Partita Allemande, 4 mics (AT2020, C414, MK012, U87), QMUL 2013 | archive.org/details/BachAllemanda_18042013 | AIFF 48/24 | CC0 | multi-mic: also a future mic-comparison exhibit |
| ML only / sealed test | Musopen Figaro — Clarinet 03 stem | commons File:Clarinet_03.wav | WAV | CC0 + Musopen | |
| ML only / sealed test | Lucette Korsoff — "Les oiseaux dans la charmille", 1911 | archive.org/details/KorsoffLesOiseauxDansLaCharmille | WAV 44.1/16 | Public Domain Mark; 1911 publication | historical hard negative |
| ML only / sealed test | Danish State Library wax cylinder violin, 1897 | commons File:56,2_Ikke-identificeret_violin-solo.flac | FLAC | CC0 | extreme band-limit |
| Not used (lossy source) | Chopin Nocturne 37/1 (Stephan), Beethoven Pathétique II (Pitman), Beethoven Cello Sonata 3 (Ubel), BWV 565 Saint-Antoine organ, USAF percussion / Airmen of Note / A Cappella Singers, Serranita 1913 quena, Rappold Ave Maria (denoised) | | Ogg/MP3/Opus | CC0 or US federal PD | could be used later if lossless originals are obtained (e.g. Musopen downloads) |

Rejected (ShareAlike, unclear consent, protected recordings, synthesized): Laucke Leyenda (BY-SA despite API "PD"), Goldstein/Pandora collection incl. Debussy Syrinx (BY-SA 2.0), Poniol60 bandoneón, Cusco harp, sikuri, son jarocho, carnival charango, gamelan, Armenian Radio Choir, Joaquín Díaz field recordings, Fagerheim, John Michel cello suites (all BY-SA); Casals 1929–39, Heifetz 1952, Menuhin 1948 (protected in the US); MacLeod (synthesized); Chiapas marimba, Pepe Villa mariachi (consent/authorship implausible); Singapore taiko (contemporary composition); Army Jazz "Sweet Georgia Brown" (composition not PD outside US).
Gaps: modern female solo voice, tango with bandoneón, mariachi, cuatro, small acoustic jazz combo, solo cello — none found under acceptable terms.

**Gate unchanged:** nothing is published until Astra's licence audit; Freesound originals need the owner's login.
