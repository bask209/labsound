# Vercel Labs UI SDK evaluation

## Recommendation

Defer production adoption. The native Preact baseline covers all three interactions with the smallest bundle and the fewest integration concepts. The SDK select does provide a stylable popup with keyboard behavior and an agent interface. Revisit that component when a LabSound picker needs those capabilities enough to justify the cost. Keep the agent bridge eligible for synthetic, local development tests. Opus can use this report as input to the ADR.

## What was evaluated

| Variant | Splitters | Spectrogram and selection | Library, codec and device pickers |
| --- | --- | --- | --- |
| D · Native Preact | Focusable separators and native pointer capture | Native pointer pan and pinch | Labeled HTML `select` |
| B · Web Components | `createResize` in a `definePrimitive` exposed as a custom element | `createViewport` in a custom element | `ui-select` with a native `ui-change` listener |
| C · React adapter | Same resize primitive exposed through React `createParts` | Same viewport primitive through React `createParts` | React Select parts via Astro’s `preact/compat` aliases |

Each variant uses the same three-panel workspace and per-variant local storage. The separator exposes its name, controlled pane, vertical orientation, current width and 144–280 px bounds. Arrows change width by 1 px, Shift+arrow by 16 px, and Home and End move to the bounds.

All variants use the bundled library manifest, existing decoder, STFT, spectrogram coordinate and pooling helpers, and `PlaybackEngine`. The prototype paints an overview raster and transforms it with the viewport. The waveform, ruler and selection readout share its time domain. The pointer and selection coordinates use seconds and Hz with a 20 Hz log floor and Nyquist ceiling. The SDK’s `createSelection` operates on item keys and `createLasso` hit-tests items. The shared scientific rectangle uses continuous coordinates, so it lives in the Preact plot.

The SDK select supplies typeahead, popup placement and dismissal, and restores trigger focus after selection or Escape. The shipped core docs describe `createTypeahead`, `createRovingFocus` and `createPopup` as composable behaviors for custom controls. The prototype uses the complete select to evaluate the integrated behavior. `createReorder` and `createVirtualizer` were reviewed in the package docs and remain unmeasured.

## Integration and maintenance

- The native adapters total 156 physical lines, including their island entry. B adds 50 adapter lines and C adds 38. Both use 139 lines of shared SDK primitive definitions. The plot, storage, key mapping, playback, picker data and styles are shared across variants. The SDK owns resize and viewport gesture state. LabSound still owns bounds, keyboard semantics, persistence, selection geometry and canvas rendering.
- B requires custom-element registration, primitive slots, `ui-*` events and an explicit property/attribute update for controlled selects. C replaces that Web Component glue with React parts and adds a build-time alias dependency. Its React and React DOM ≥19 peers are declared in the package, while this worktree resolves their imports to Preact 11.2.0 at build time.
- All variants use LabSound’s Pop Signal token stylesheet. B and C share popup and option styles through `data-slot`, `data-highlighted`, and package placement properties. D’s trigger follows the stylesheet and its popup follows the operating system. The prototype preview uses a separate Astro configuration, so these measurements do not cover the site’s production CSP.
- The evaluation pins all three SDK packages at `0.1.0-beta.23`. The installed packages contain version-matched skills, docs and types. No changelog or release history was present in those packages, so API churn could not be quantified offline. A future trial should pin the version and rerun keyboard, focus, coordinate and accessibility checks on upgrades.
- Core declares no runtime dependencies. Web declares core as a peer. React declares core, React, React DOM and React types as peers. The packages are Apache-2.0 and ship `LICENSE` files. No package `NOTICE` files were present. A production adoption would add the bundled SDK packages and their Apache license texts and applicable attribution to LabSound’s generated notices.

### Preact compatibility and Astro hydration

B and D prerender their markup and use `client:load`, `client:idle` and `client:visible`. C mounts with `client:only="preact"` on all three paths. Its selector and core primitives work through Preact 11 compat in the browser. Switching C to the same SSR directives as B causes Astro static route generation to fail with `Cannot find package 'react' imported from …/@ui-sdk/react/dist/select.js`. A second attempt with `vite.ssr.noExternal: ['@ui-sdk/react']` produced the same error. The production timing runs use C’s client-rendered island. Astro’s idle and visible hydration remain unverified for C.

## Measurements

The [raw results](results.json) include every timed trial, drag frame interval, Playwright ARIA snapshot, axe result and audio state sample. The build script reads the prototype HTML to find each island and renderer entry, walks their JavaScript imports, and counts each chunk once per variant. Gzip is computed per chunk at level 9. Eager bytes include shared Preact, the island renderer and shared Lab code. The additional lazy column is reachable dynamic JavaScript. It excludes assets loaded through other mechanisms, such as audio and worklet URLs.

| Variant | Island entry raw / gzip B | Eager raw / gzip B | Additional lazy raw / gzip B | SDK package count |
| --- | ---: | ---: | ---: | ---: |
| D | 2,929 / 1,317 | 37,936 / 16,478 | 46,741 / 19,193 | 0 |
| B | 30,096 / 10,875 | 215,357 / 79,197 | 85,580 / 33,098 | 2 |
| C | 22,067 / 9,059 | 207,328 / 77,381 | 85,580 / 33,098 | 2 |

B adds 62,719 gzip bytes and C adds 60,903 at startup. `npm ls --all --omit=dev --long --json` counted 271 installed production paths across the evaluation worktree. It returned `ELSPROBLEMS` for missing React peers and optional Sharp/WASM tree issues. The React packages themselves were absent. The package counts in the table describe the distinct SDK packages reachable by each variant.

### Browser timing and playback

The browser script rotates variant order across ten trials per browser and creates a fresh context per trial. Mount and STFT-ready times are measured from navigation using marks in the island’s first effect and post-STFT layout effect. The key timings end at the target DOM attribute write, observed by `MutationObserver`. Drag timing uses `requestAnimationFrame` intervals during a splitter drag. Heap is the JS heap used after audio and plot readiness. Firefox does not expose `performance.memory`.

| Browser | Variant | Mount ms | STFT ready ms | Heap MiB | Resize key ms | Zoom key ms | Picker key ms | Drag frame ms |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Chromium 159 | D | 55.80 | 416.00 | 28.09 | 0.30 | 0.50 | 2.10 | 16.70 |
| Chromium 159 | B | 76.95 | 431.80 | 29.86 | 0.85 | 0.70 | 2.50 | 16.70 |
| Chromium 159 | C | 70.55 | 420.95 | 29.71 | 1.00 | 0.75 | 4.75 | 16.70 |
| Firefox 159 | D | 96.00 | 440.50 | — | 1.00 | 1.00 | 2.00 | 17.08 |
| Firefox 159 | B | 124.00 | 490.00 | — | 3.00 | 1.00 | 4.00 | 17.08 |
| Firefox 159 | C | 111.00 | 480.00 | — | 2.00 | 1.00 | 6.00 | 17.08 |

These medians are from a headless Linux desktop run at 1280×900. Firefox key durations reflect its timer granularity. B and D also completed one idle and one visible hydration smoke check per browser. Both started in the viewport for that check. WebKit is defined in the harness and Playwright config. It could not launch on this host because its system dependencies were missing.

Playback was exercised separately with the default 12 s FLAC clip looped through the real `PlaybackEngine`. The script samples its position and worklet underrun evidence before and after 10 s of alternating wheel zoom, pointer pan and splitter dragging. That counter measures engine worklet scheduling under this lab load. Output-device dropouts and audible quality were outside this run.

All six Chromium and Firefox runs advanced the frame counter and recorded **zero measured underruns** across 43–46 interaction cycles per run. B and C had larger eager bundles, slower mount and picker updates, and similar drag frame medians. This single-host run detected no engine underrun difference.

### Accessibility, touch and scientific coordinates

- Chromium returned zero axe-core violations in five states across the variants. The browser ran the closed workspace for D, and closed and open picker states for B and C. Firefox’s page crashed in all five axe scans in the recorded run, including with axe’s legacy frame mode. Standalone axe injection also crashed with and without Firefox’s Ion JIT. Firefox’s axe counts are unavailable. The ARIA snapshots were collected before the scans in both browsers.
- The ARIA snapshots expose named separators and comboboxes, a named viewport and the selection status. B and C expose a named listbox with options and an expanded trigger when open. D exposes native select options. Playwright cannot inspect the native OS popup. DOM accessibility snapshots and automated rules are proxies for assistive technology. Human screen-reader speech and physical touch hardware were outside this run.
- Browser tests cover splitter keys and pointer resizing with persistence, keyboard zoom, wheel anchoring and panning, sample/codec changes, typeahead, keyboard popup navigation, outside dismissal and Escape focus return. The Pixel 7 Chromium project exercises touch resizing, pinch zoom and selection in all three variants and option taps in B and C. The narrow layout uses horizontal scrolling around the three panels.
- Five coordinate unit cases cover scales at zoom 1×, 2×, 4× and 8× and midpoint anchoring and bounds. Frequencies and times are compared with closed-form expectations. Browser tests also compare delivered pointer pixels with the displayed seconds and Hz, then verify the synchronized ruler and waveform selection. Precision of the displayed cursor and selection is 0.001 s and 0.1 Hz.

The browser script collected all 60 timed samples and six playback runs. It exited 1 because the Firefox axe scans were incomplete. Individual errors and the WebKit launch error are in [results.json](results.json).

## Development-only agent bridge

Variant B loads the agent only under Astro dev with `?uisdk-agent=1`. Its Playwright test uses `snapshot` and `query` to read the public mock device picker and `act` to select USB headphones. `data-agent-secret` keeps the mock filename control discoverable and replaces its value with `[redacted]`. `data-agent-hidden` removes the mock ABX control from the snapshot and prevents querying it. The action allowlist rejects writes to both fixtures and only allows `setValue` on the three named public selectors. The fixtures are synthetic DOM content. Production scans cover the SDK bridge markers and fixture strings.

The evaluation build produced nine prototype routes. Its 27 HTML and JavaScript files had zero bridge-marker hits. The normal production build produced 72 pages. Its 159 HTML and JavaScript files had zero bridge-marker hits and zero prototype routes.

The shipped docs say `createAgent` permits supported unmarked actions by default and rejects a required confirmation without `allow`. That default is too permissive for LabSound. The test bridge supplies its own allowlist and denies WebMCP actions. `document.modelContext.registerTool` was unavailable in the tested Chromium and Firefox sessions, so `registerTools` did nothing. Snapshot/query/act can shorten synthetic picker navigation and regression checks. They share the component’s exposed state, and visual review and assistive-technology testing still need separate coverage.

## Validation

| Run | Passed | Failed |
| --- | ---: | ---: |
| Coordinate Vitest run | 5 | 0 |
| Full Vitest run | 599 across 66 files | 0 |
| Development Playwright (Chromium, Firefox, Pixel 7 emulation) | 25 | 0 |
| Production preview Playwright (same projects) | 25 | 0 |

Both Astro builds completed. The Playwright agent test exercised redaction and a picker action in dev, and checked that the bridge and fixtures were absent even with the opt-in flag in preview. No changes to the shared API or contracts are proposed. The outstanding browser checks are WebKit and Firefox axe on a host where both can run.

## Reproduce

Run from the evaluation worktree using the pinned packages and installed Playwright browsers.

```sh
npx astro build --config astro.proto.config.mjs
npx astro build --outDir ./build-cache/uisdk-production-audit
npm ls --all --omit=dev --long --json | node scripts/uisdk-eval/build-metrics.mjs
npx vitest run --configLoader native --no-cache --maxWorkers 4 tests/unit/uisdk-coordinates.test.ts
npx vitest run --configLoader native --no-cache --maxWorkers 4
CI=1 PW_PORT=47896 npx playwright test -c scripts/uisdk-eval/playwright.config.ts --project chromium --project firefox --project touch
CI=1 PW_PORT=47896 UISDK_PREVIEW=1 npx playwright test -c scripts/uisdk-eval/playwright.config.ts --project chromium --project firefox --project touch
```

Start `npx astro preview --config astro.proto.config.mjs --host 127.0.0.1 --port 47896` and run `CI=1 PW_PORT=47896 node scripts/uisdk-eval/browser-metrics.mjs` against it. WebKit is also defined as a Playwright project and can be selected on a host with its installed system dependencies.
