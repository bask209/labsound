# WebGPU scientific compute

The browser compute API in `src/lib/gpu/index.ts` runs a batched radix-2
decimation-in-time FFT with Float32 complex intermediates. The first eight
butterfly stages use workgroup memory. Larger transforms use separate dispatches
for the remaining stages. The supported GPU sizes are 256 through 16,384,
inclusive, in powers of two. The forward transform uses the negative exponent
and is unnormalised. The inverse used for correlation divides by the FFT size.

The STFT uses the CPU's periodic windows and frame coordinates. For window sum
`S`, window squared sum `U`, sample rate `fs`, and one-sided multiplicity
`m` (1 at DC and Nyquist, 2 elsewhere), amplitude dB uses
`10 log10(m² |X|² / S²)`. PSD uses `10 log10(m |X|² / (fs U))` in dB re
1 FS²/Hz. Centered frames include explicit zero padding and use centres
`k*hop`. Unpadded frames have centres `k*hop + N/2` and require a complete
window. Both modes honor the configured dB floor.

Alignment uses `IFFT(conj(FFT(ref)) * FFT(cand))`. For long inputs it pairs
disjoint reference intervals with candidate intervals that include the entire
requested lag band. It sums the interval dot products in Float64 and applies
Pearson normalization over the actual overlap at each lag. The winning peak,
its neighbours and the runner-up are refined with Float64 time-domain dot
products. The CPU reference handles ambiguous peaks, ill-conditioned overlaps
and search bands too wide to leave a 2,048-sample reference block.

Each FFT or STFT tile uses at most 2 MiB per complex work buffer, subject to
adapter limits. The two work buffers, GPU output and staging buffer together
use at most 8 MiB, plus coefficients and uniforms. A device processes one GPU
job at a time. Buffers are destroyed after readback, on abort or on failure.
Input and final result arrays remain proportional to the submitted data. CPU
alignment fallback uses the existing CPU reference and its full FFT workspace.
The worker transfers result buffers, copies inputs and ends active cancellation
by terminating the worker. Direct calls check cancellation during asynchronous
GPU work and between CPU FFT batches or STFT frame groups. Use the worker for
interruptible CPU alignment.

## Parity protocol

These thresholds were set before inspecting GPU results.

| Measurement | Bound |
| --- | --- |
| Complex FFT error relative to the batch's peak spectral magnitude | ≤ 2 × 10⁻⁶ |
| STFT reconstructed linear power, above −60 dB relative to the frame peak | ≤ 10⁻⁴ per-bin relative error |
| STFT power from −100 through −60 dB relative to the frame peak | ≤ 2 × 10⁻² per-bin relative error |
| STFT power below −100 dB relative to the frame peak | ≤ 2 × 10⁻¹² absolute error divided by the frame peak power |
| Known signed integer lag | Exact coarse lag and fine lag within 5 × 10⁻⁹ samples |
| Known affine-copy Pearson coefficient | Error < 5 × 10⁻⁸ |

Playwright checks the full batched FFT against analytical impulse and sine
spectra, and the tiled STFT against direct DFT sums and the CPU implementation.
Alignment cases use signed shifts of a synthetic broadband signal with known
gain, DC offset and polarity. Unit tests exercise the host's tiling and lag
scoring with independent time-domain dot products.

## CPU-only host evidence, 2026-12-01

Chromium compiled the five WGSL pipelines. The worker cancellation and restart
test passed. SwiftShader reported a device, then its GPU process exited with
`SIGSEGV (SEGV_ACCERR)` on a standalone no-op compute submission. The installed
Chromium 1243 and 1255 software paths did not complete that submission. Four
browser tests skipped with the compute-probe reason, covering FFT parity, STFT
parity, alignment parity and actual-device recovery. No GPU execution or
speedup figures were obtained on this host. Software adapter timings on
other hosts are **NOT representative of real GPUs**.

Run `node scripts/bench-gpu.mjs` for a local benchmark, or set
`LABSOUND_GPU_HARDWARE=1` to use Chromium's ordinary hardware selection. The
script times fresh and reused workers. It measures initialization, shader
compilation, allocation and command encoding, upload, compute, readback,
cleanup and CPU analysis. Phase isolation waits for queue completion, so the
crossover uses separate warm measurements without those extra waits. Worker
startup, sample packing, output conversion, and messaging appear in the
unattributed part of measured wall time. The benchmark reports the first
workload for which the GPU is at least 10% faster than the CPU at that and
every larger measured point of the same operation.

| CPU worker job | Sizes | Warm median milliseconds without phase isolation, in size order |
| --- | --- | --- |
| FFT | 1,024 × 8, 64, 256, 512 | 0.6, 3.5, 16.2, 25.0 |
| STFT | 1,024 × 8, 64, 256, 512 frames | 1.0, 2.4, 5.5, 13.8 |
| Alignment, ±96 samples | 4,096, 8,192, 48,000 samples | 1.1, 2.1, 9.2 |

No crossover could be derived here. Automatic selection stays on CPU for
detected software adapters. On hardware adapters it uses a provisional
threshold of 2²⁰ work units, configurable per engine or worker. Work is
`N × log2(N) × batches` for FFT and STFT and twice that per alignment tile.
Pass `backend: 'gpu'` to run a parity or benchmark probe independently of
the threshold. The production crossover and hardware parity still require
measurement on a working adapter.
