# Browser encoders

Workflow B can create variants from decoded, planar Float32 PCM. Encoding runs in a dedicated browser worker. The caller copies at most 4,096 frames per channel per transfer, waits for worker acknowledgement, and can abort during setup, encoding or flush. Limits are 256 MiB each for input PCM and output. The MP3 and Vorbis WASM files are fetched only when the corresponding encoder is requested. Audio and results stay on the device.

| Codec | Backend and container | Settings and timing |
| --- | --- | --- |
| MP3 | LAME 3.100 via `wasm-media-encoders` 0.7.0, MPEG Layer III | Mono/stereo at 8, 11.025, 12, 16, 22.05, 24, 32, 44.1 or 48 kHz, subject to LAME accepting the bitrate without rate conversion. Default 128 kbps CBR. LAME VBR quality ranges from 0 (best) to below 10. The worker prepends a Xing/Info–LAME timing frame with 576 samples of encoder priming and padding derived from the audio frame count. The MP3 decoder's synthesis delay is handled by the existing decode pipeline. |
| Vorbis | Xiph libvorbis 1.3.7 via `wasm-media-encoders` 0.7.0, Ogg | Mono/stereo, quality −1 to 10 (default 3). The libvorbis stream carries the Ogg end granule. |
| Opus | WebCodecs, Ogg | Mono/stereo, default 128 kbps VBR, requests 20 ms packets. The muxer copies pre-skip from the encoder's `OpusHead`, counts packet durations at 48 kHz and writes the final granule as pre-skip plus the input duration rounded to 48 kHz frames. Ogg pages have sequence numbers and CRCs. |
| AAC-LC | WebCodecs, MP4 | Mono/stereo below 65,536 Hz, default 128 kbps CBR. A continuous negative packet origin and a consistent packet count establish priming and end padding for the MP4 timing tables. Otherwise timing fields are absent, the full packet timeline is preserved, and the comparison reports measured lag. |
| FLAC | LabSound FLAC 1, native FLAC | One to eight channels in FLAC channel order. Signed 16- or 24-bit PCM (default 24), rounded to nearest with ties toward +∞ and no dither. The settings record the number of samples whose rounded codes exceed the target range. FLAC is bit-exact on the resulting integer grid. |

The FLAC encoder applies the lossless toy's backward-difference predictors of orders 0–4 to each channel independently. It searches up to 16 Rice partitions per subframe, minimizing exact Rice bit cost including warm-up and parameter bits. Constant and verbatim subframes cover constant and incompressible blocks. Frames have up to 4,096 samples per channel plus CRC-8 and CRC-16. STREAMINFO records frame sizes, the sample count, and MD5 over interleaved, signed, native-width little-endian integers. No resampling is performed. The stream encodes the supplied PCM and carries no claim about its earlier provenance. [FLAC format specification](https://www.rfc-editor.org/rfc/rfc9639.html)

## Browser support and round-trip evidence

MP3 and Vorbis require a dedicated worker and WebAssembly. FLAC uses TypeScript in a dedicated worker. Opus and AAC depend on the browser and OS. A default stereo 48 kHz probe calls `AudioEncoder.isConfigSupported` and the worker probes each actual requested configuration again. Native encoder versions are unreported by WebCodecs. Browser decode support is separate from encoder support.

On the installed Playwright Chromium build, a three-second, stereo 48 kHz fixture returned all 144,000 frames through `decodeFile` for MP3, Vorbis, Opus and FLAC. The existing alignment and loudness pipeline measured lags of +0.000007, +0.004447, −0.022004 and 0 samples, respectively. All four had a zero-frame integer offset and remeasured loudness mismatch below 0.1 LU. This build did not expose AAC encoding for the default configuration. The AAC MP4 muxer was tested independently with FFmpeg AAC packets and ffprobe checked the declared and unknown-timing cases.

Node tests use FFmpeg 7.0.2 to decode 16- and 24-bit FLAC bit-exactly and compare its PCM MD5 against an independently serialized integer fixture and STREAMINFO. FFmpeg/ffprobe also check MP3 and Vorbis stream parameters, decoded duration, alignment and residual on tonal input. FFmpeg packet side data checks the MP3 delay and padding in the LAME tag.

## Third-party notices

- `wasm-media-encoders` 0.7.0 uses the MIT license for its JavaScript wrapper. LabSound loads its unmodified codec WASM files. [Versioned wrapper distribution](https://www.npmjs.com/package/wasm-media-encoders/v/0.7.0)
- LabSound distributes the wrapper source and locked build inputs with the test audio omitted. The archive SHA-256 is `983f3f4452cceae06c17c09a5e75479043a6225f29c32e6804cb01c7942e7183`. [Wrapper source archive](../../public/sources/wasm-media-encoders-0.7.0-src.tar.gz)
- LAME 3.100 is copyright the LAME project and its contributors. It is distributed under the GNU Library General Public License. The exact LAME source pinned by wasm-media-encoders v0.7.0 (upstream 3.100 plus one commit that disables printf), the wrapper's build files and rebuild/substitution instructions are published at [/sources/](../../public/sources/README.txt). A byte-for-byte rebuild of `mp3.wasm` has not yet been verified. [LAME 3.100 source and notices](https://sourceforge.net/projects/lame/files/lame/3.100/) · [LGPL text](https://www.gnu.org/licenses/old-licenses/lgpl-2.0.html)
- Xiph.Org libvorbis 1.3.7 is copyright Xiph.Org Foundation and its contributors under the BSD license. [Versioned libvorbis source and notices](https://downloads.xiph.org/releases/vorbis/libvorbis-1.3.7.tar.xz)

The MP3 patent licensing program ended in 2017 after expiration of the licensed MP3 patents. AAC encoding uses the implementation supplied by the browser or operating system. LabSound's AAC code packages the resulting packets into MP4. [Fraunhofer IIS MP3 history](https://www.iis.fraunhofer.de/en/ff/amm/consumer-electronics/mp3.html)
