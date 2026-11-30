# Media engine validation notes

## Native decoders

| Container | Reader and validated coverage |
| --- | --- |
| RIFF WAVE / RF64 | Native PCM 8/16/24/32-bit integers and Float32/Float64. FFmpeg fixtures cover ordinary and extensible headers, RF64, mono, stereo, 6 channels, and a one-frame recording. |
| AIFF / AIFC | Big-endian PCM, AIFC NONE and little-endian sowt, fl32/FL32, and the 80-bit extended sample-rate field. FFmpeg fixtures cover 8/16/24/32-bit integers, sowt, and float. |
| Native FLAC | STREAMINFO, 4–32-bit integer PCM, one to eight channels, constant/verbatim/fixed/LPC subframes, Rice/Rice2 and escapes, wasted bits, and all stereo decorrelation modes. Verified against FFmpeg encodings at levels 0, 5, and 8 and against independently specified corner-case vectors. |
| MPEG Layer III | Frame headers for native rate and mono/stereo, Xing/Info frame counts, and LAME-style delay/padding fields. |
| MP4 AAC | `mp4a` and `esds` AudioSpecificConfig, timing and sample tables, simple edit lists, and Apple `iTunSMPB` freeform timing. |
| Ogg Opus / Vorbis | Identification packets, Opus pre-skip and packet/granule end trim, Vorbis rate/channels and granule duration. |

The byte readers check container and chunk boundaries before reading
samples. Known decoded allocations are checked against a 2 GiB ceiling,
including coexisting source, output and major workspace buffers where
applicable. The FLAC reader grows against verified frames rather than
allocating from the declared sample count. Actual memory available in a
browser can be lower. Native decoding and hashing operate on whole files.

FLAC frame headers and complete frames are verified with CRC-8 and CRC-16,
respectively. The decoded interleaved PCM is checked against the STREAMINFO
MD5 when present. A mismatch throws `E_CHECKSUM_MISMATCH`. An all-zero
STREAMINFO digest indicates absent verification data. The original SHA-256
covers the complete source bytes. Integer `pcmSha256` covers interleaved,
signed, little-endian samples in `ceil(bitsPerSample / 8)` bytes per sample,
sign-extended to the storage width. Float PCM is exposed as Float32,
including finite values above full scale. A Float64 source can lose
precision on conversion. The exact 32-bit integer representation remains
available separately from the Float32 playback samples.

The lossy path requests an OfflineAudioContext at the probed rate, verifies
the browser's rate and channel count, and uses declared trim points when the
returned length identifies which edits the browser already applied.
`delayRemoved` remains false when those edits are unknown or ambiguous.
Trimming MP3 raw output assumes the 529-frame MPEG synthesis convention
used by FFmpeg/LAME. Vorbis reports no encoder delay through the current
probe. Browser codec availability and gapless behavior can vary.
Unsupported cases include fragmented MP4, multiple audio tracks, complex
AAC edit lists, PCE-based AAC channel layouts, chained/multiplexed Ogg,
MP3 free format, ALAC, WavPack, and DSD. WebCodecs demuxing is deferred.

## Transport and diagnostics

One engine uses one AudioContext and one AudioWorkletNode for all loaded
slots. It copies native-rate source channels once, or creates separate
resampled channels, then transfers the playback buffers to the worklet.
Resampling uses the shared DSP implementation and appears in the diagnostic
processing records. Constant slot gain and common digital volume default
to 0 dB and −18 dB, respectively. The crossfade uses cosine/sine weights at
the same read index for both slots, with endpoints over the nearest
whole-frame 5 ms interval. Correlated signals can sum above both source
levels during a crossfade. The supplied gain and volume determine the
available headroom. Loop ranges are start-inclusive and
end-exclusive at context rate. Seeks fade out before moving the read
head and fade back in. Play and pause use linear ramps, and stop silences at
the next command boundary and resets the cursor. A switch received mid-fade
starts after the current fade, with the latest queued destination taking
precedence.

`onState` delivers route, interruption, visibility, underrun and late events
as a second argument. Device and sink changes increment `routeChanges` and
pause playback. Hidden pages and interrupted contexts also pause, with
replay requiring a subsequent play action. These events can invalidate ABX
trials. Position reports come from the renderer at no more than 30 Hz.
Underruns count observed missing slot data or skipped render frame
intervals. The browser can conceal gaps in downstream audio delivery.

Device evidence comes from browser fields. Output channels describe the
configured Web Audio destination. Sink labels depend on the browser exposing
a matching output device. Multichannel playback requires a destination that
can represent the loaded channels. Bit-perfect output is unavailable in
diagnostics. There has been no physical DAC, OS mixer, analog volume, or
output-rate verification.

## Validation scope

`UV_USE_IO_URING=0 npx --no-install vitest run tests/unit --maxWorkers 1 --configLoader native --no-cache`
runs the media tests with installed dependencies and one worker. The
native config loader avoids a write to the shared dependency directory.
Tests compare exact integer PCM with FFmpeg raw s32le at 44.1, 48, 96 and
192 kHz, and float output with FFmpeg Float32 conversion. They cover FLAC
checksums, malformed lengths, truncated input, random bytes, lossy probes
and mocked native-rate/gapless decoding using FFmpeg output. Transport
checks cover switches, crossfade power, sample-exact loops, gain, ramps,
interruptions and route events. The isolated media branch tests the
same-rate engine path pending the shared DSP merge.

The unit transport runs in Node. Real-browser AudioWorklet output,
codec support and gapless behavior, device routing, and underruns under
rendering or inference load remain unverified. Headless Chromium exited at
launch in the workspace sandbox with `shutdown: Operation not permitted`.
