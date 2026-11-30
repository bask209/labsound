# LabSound sample library

Eight original stereo recordings, each 12 seconds long, were synthesized for
the listening challenges. The recordings are dedicated to the public domain
under CC0 1.0 Universal. Credit is **LabSound contributors (procedurally
generated)**. The synthesis and build code ships under Apache-2.0.
[CC0 1.0 legal code](https://creativecommons.org/publicdomain/zero/1.0/legalcode)

| Recording | Material and listening use |
| --- | --- |
| `piano-nocturne` | Arpeggiated chords and a melody with stretched partials and different decay times |
| `brushed-cymbals` | Syncopated hats, washes and brush strokes with sharp attacks for pre-echo |
| `plucked-guitar` | Stereo Karplus–Strong guitar arpeggios with fractional delay |
| `synth-pulse` | Pulsing bass and high, band-limited sawtooth arpeggios |
| `castanets-transients` | Castanet-like clicks in phrases with silence between attacks |
| `choir-pad` | Layered vowel formants, vibrato and breath-like noise |
| `sweep-tones` | 50 Hz–15.5 kHz logarithmic sweep and six separate spectral lines |
| `jazz-trio` | Walking bass, swung ride cymbal and syncopated piano chords |

## Rebuild and verify

Run `node scripts/build-samples.mjs` or `npm run samples` from the repository
with Node.js 24 and FFmpeg/FFprobe 7.0.2 available. The builder uses one FFmpeg
job at a time and requests one codec and filter thread per job. It writes the
temporary 48 kHz, signed 24-bit PCM WAV masters in the system temporary
directory. The committed `master.flac` files contain exactly the same PCM.
The build independently decodes each FLAC with FFmpeg and verifies its PCM
SHA-256 against the generated WAV. The manifest records both the WAV
checksum and the canonical interleaved 24-bit little-endian PCM checksum.

Every variant encodes the full, shared 576,000-frame master region. The builder
uses one constant gain per source, chooses it using measured integrated loudness
and true peak, and leaves sparse recordings quieter to retain their attacks.
Every codec receives the same gain and PCM. The assets have no surrounding
recorded audio context beyond the 12-second score. The scores place their
first attacks away from frame zero and use a common ending fade.

The build contains 64 audio files and the manifest, totaling 26,533,457
bytes. The largest file is 2,762,090 bytes. The highest measured variant
true peak is −1.4 dBTP. The sparse castanet recording is −24.0 LUFS, and
the other masters range from −17.7 to −16.0 LUFS.

| Format | Presets |
| --- | --- |
| FLAC | Level 8 |
| MP3 | LAME CBR 128 and 320 kb/s, VBR V2 |
| AAC | FFmpeg native AAC at a 128 kb/s target, M4A container |
| Opus | 64 and 128 kb/s VBR targets, Ogg container |
| Vorbis | Quality 3, Ogg container |

The [manifest](../public/audio/manifest.json) records exact encoder, FFprobe
and loudness commands using filenames relative to each temporary clip
directory. Loudness and peaks come from FFmpeg's `ebur128` over the
decoder output. Measurements in the manifest have FFmpeg's 0.1 dB / LU
display precision. Effective bitrate includes container overhead and uses
the common 12-second duration. Preset bitrate numbers describe settings
within each codec.

The delay and padding fields are FFprobe packet side data at the reported
sample rate. A value of `null` means FFprobe did not expose that field. These
fields describe FFmpeg's decoder-facing skip/discard instructions. For
example, MP3 front skip includes MPEG synthesis latency, and an AAC
presentation duration can end inside the last decoded frame even when
FFprobe reports zero discard padding. Use the declared presentation region
and validate alignment and loudness on the actual decoded buffers before
running a formal test.
