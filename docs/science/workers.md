# Analysis workers

The module worker performs native decoding, CPU STFT, comparison and loudness
on the visitor’s device. It uses the engine’s existing decode, FFT, alignment,
resampling and BS.1770 kernels. Worker and in-thread paths use the same
analysis functions and floating-point operation order. The comparison follows
`labsound.compare@1`, including integer trim, gain matching, remeasurement and
the aligned residual. Comparison only copies the float planes it analyzes.
See the [worker protocol and client API](../API.md#worker-protocol-v1).

## Cancellation and progress

STFT yields between batches of whole frames. Comparison yields between
analysis stages and in the mid-channel, gain and residual loops. Alignment,
resampling of a single channel, each loudness measurement and native decode
use synchronous engine kernels. Cancellation reaches those kernels at the next
checkpoint. The client rejects immediately on abort, suppresses subsequent
progress and retains the execution slot until the active worker replies.
Disposing the client terminates the worker and releases its listeners. The
in-thread path has the same checkpoint boundaries. A browser-owned
`decodeAudioData` call can finish after cancellation.

## Memory estimates

- PCM output uses four bytes per frame per channel. Native integer decode also
  retains four-byte integer codes. With a known file size the estimate counts
  the retained file and worker input, plus peak parsing or hashing workspace.
  The integer hash uses packed bytes at the source bit depth, with a copy during
  the digest. FLAC workspace includes block scratch and the integer chunks
  during flattening. Lossy decode counts the browser PCM and planar output,
  with extra frames for decoder delay and padding. Set `workspaceBytes` to
  include known derivatives or other allocations held during decode.
- STFT counts two Float32 input buffers, four bytes for every frame/bin pair,
  eight bytes for each frame centre and 64 bytes per FFT sample for workspace.
  Centered STFT includes the frame at sample zero. A non-centered transform
  only includes complete frames.
- `deviceBudget()` uses one eighth of the browser’s reported device memory,
  capped at 512 MiB to align with `decodeLocalFile`’s file-read ceiling. The
  default is 256 MiB when the browser gives no usable report. `admit` advises
  whether to offer an excerpt based on the working-set estimate. The estimate
  covers typed arrays and the specified workspace. Browser heap overhead,
  other tracks and caches depend on the calling view. Decoder allocation
  guards and the shared local-file read queue still apply.
- DSD expands by 8× if unpacked to one byte per native bit, or 32× if expanded
  directly to Float32 at the native bit rate. The existing DSD converter works
  in bounded chunks and returns 88.2 kHz PCM. For DSD64, the returned Float32
  uses the same number of bytes per second per channel as the packed DSD
  input because the rate also drops 32×. The estimate counts packed file
  copies, decimated PCM and chunk workspace. The separate converter enforces
  its existing 180-second input limit.
