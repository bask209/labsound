# 10 — Architecture, builds and Cloudflare Free

## Proposed stack (verify before committing)

TypeScript, Astro static routes, React for interactive islands, Vite, original CSS/design tokens with accessible primitives, Three.js, WGSL/TSL, Canvas/SVG, Web Audio/AudioWorklet, Web Workers, Rust or C/C++ WASM DSP/codec modules, optional WebCodecs verified by capability, compact ML inference via JS or ONNX Runtime Web, IndexedDB/OPFS, optional Service Worker, Vitest and Playwright, Wrangler. Prefer minimal focused libraries and stable interfaces over unnecessary dependencies. No production backend or database server. CPU-only local builds and model generation. Use locked versions, reproducible build commands and dependency audit.

Potential structure (simplify where warranted):

```
apps/web/              # localized static pages and islands
packages/design/       # design tokens, accessible components
packages/audio-core/   # formats, immutable data, shared contracts
packages/playback/     # transport, worklet, output diagnostics
packages/codecs/       # WASM adapters and capability matrix
packages/dsp/          # reference math and accelerated variants
packages/alignment/    # match/sync and transformation records
packages/loudness/     # BS.1770 and gain decisions
packages/ml/           # local inference, model metadata
packages/visuals/      # 2D/3D views, compute and selection
packages/experiments/  # state, ABX, statistics
packages/i18n/         # dictionaries, route map, formatters
content/{en,es}/       # bilingual lessons and methodology
wasm/                  # reproducible native library build scripts
ml/                    # CPU training, datasets manifest, evaluation
assets/audio/          # licensed clips/manifests
fixtures/              # reference signals, independently generated golden data
scripts/               # build, lint, CI, asset budget, release
docs/                  # design, science, research, security, status, ADRs
```

Define explicit contracts before concurrent code: `SourceDescriptor`, `DecodedChunk`, `AnalysisConfig`, `TimeRange`, `AlignmentResult`, `LoudnessReport`, `ProcessingRecord`, `PlaybackState`, `DeviceDiagnostic`, `ExperimentConfig`, `Trial`, `ExperimentResult`, `ModelCard`, `LocalizedExhibit`, `CapabilityMatrix`. Include IDs, units, sample-index/time conversion conventions, versioning, statuses and error codes. Derived objects refer to immutable sources. Separate math from presentation and localization. Worker message schemas carry operation ID, progress, result/error, cancellation, ownership of buffer and cleanup. Avoid uncontrolled shared mutable state. Provide deterministic reference path independently callable in CI.

## Cloudflare Free deployment

Prefer Workers Static Assets or Pages if better justified after current official documentation check. Serve static HTML/JS/CSS/WASM/ONNX/audio/manifest assets over HTTPS. Configure build output and custom domain via environment, no domain purchase or public deployment without approval. No Workers AI, R2, D1, KV, Durable Objects, paid Worker, backend storage or service required. Avoid ordinary static requests invoking dynamic Worker. Do not enable billable plans or rely on third-party free services as hidden infrastructure. Verify current terms/limits, document dates and official links. Historical assumptions to check: 25 MiB individual asset cap, 20,000 static assets on free Workers deployment, free unlimited static asset requests. Do not rely on these as guarantees of future pricing. Check Pages-specific differences if chosen.

## Large dependencies

Default FFmpeg WASM and ORT WASM may exceed individual asset size cap. Build minimized audio-only WASM with required demuxers, decoders, encoders, filters only; prefer small standalone codec libraries where valid. Strip debug/unneeded modules and inspect actual build outputs. Reduced-operator ORT or simpler JS inference if needed. No reliance on compression to bypass raw asset limits; verify actual deploy acceptance. Audio clip variants generated on demand or individually hosted under caps. Avoid full DSD albums as static assets. CI checks file count and actual byte size per file, reports largest assets, fails on limit breach. No external CDN fallback to conceal unsupported sizes. Lock build provenance and check licensing for every module.

## Hosting configuration

Use versioned immutable hashed assets with long cache, short/revalidatable HTML and manifests. Set Content-Type for WASM, static headers, CSP compatible with verified WASM/WebGPU use, no arbitrary unsafe-inline/eval unless narrowly justified, `X-Content-Type-Options`, referrer policy, appropriate permissions policy and frame protections. COOP/COEP and CORP as needed for cross-origin isolation, SharedArrayBuffer and WASM threads; test both isolated and fallback cases. Serve all dependencies same origin. Avoid third-party scripts/fonts/analytics. Service worker optional, versioned cache with safe updates and clear local data controls; do not cache personal audio without explicit user intent. Never put private filenames in URLs or cache keys that leave browser. Verify localized static route links, custom 404, canonical/hreflang, sitemap and share metadata. Production origin configurable; staging can use Cloudflare preview under owner's approval.

## Build and operations deliverables

README with CPU-only Linux prerequisites, install, lint, dev, test, fixture generation, model train/evaluate/export, build, preview, asset audit, license/SBOM and deployment commands. Use package lockfiles and pinned compiler/toolchain versions. CI runs scientific tests, browser tests, bilingual coverage, security and asset checks on CPU. Keep user-supplied secrets out of repo; no API tokens in client. Deploy using explicit owner-provided authorization, never register domain, change DNS or enable billing automatically. Provide dry-run/preview, deployment checklist, versioned release, rollback to prior static artifact, maintenance update procedure and known limitations. If credentials or real devices unavailable, mark deployment/hardware checks blocked; deliver build ready for owner, not claim public release.
