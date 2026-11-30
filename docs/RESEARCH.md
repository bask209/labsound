# Research register

| ID | Question | Source (accessed 2026-11-30) | Finding | Decision |
|---|---|---|---|---|
| R-01 | Cloudflare Free static asset limits | developers.cloudflare.com/workers/platform/limits (dated 2026-11-25) | 25 MiB/file, 20,000 files/version, Worker 64 MiB; 100k Worker requests/day | ADR-001; enforced in scripts/audit-assets.mjs |
| R-02 | Are static asset requests billed / do they invoke Workers? | …/workers/static-assets/billing-and-limitations (2026-11-12) | Free and unlimited; no Worker invocation when a file matches; Range requests return 200 full file | No Worker script |
| R-03 | Custom headers without a Worker | …/workers/static-assets/headers (2026-11-12) | `_headers` applies to static assets; 100 rules | public/_headers |
| R-04 | Pages alternative | developers.cloudflare.com/pages/platform/limits (2026-11-28) | 20,000 files, 25 MiB, 500 builds/month | Not needed; Workers Static Assets chosen |
| R-05 | Astro CSP support | astro 7.4.13 source (`security.csp`) | Hashes inline scripts/styles into meta CSP | astro.config.mjs |
| R-06 | Host capacity | local inventory | 12 cores, 15 GiB RAM (≈9 GiB free), 80 GB disk, no GPU used; Node 24.15, FFmpeg 7.0.2 static, Python via uv | agents limited to ≤4 threads |
| R-07 | Agent availability | `codex exec -m gpt-6.2-astra/sol` probes | Both responded (Codex 0.172.0) | real delegation |
Open: verify BS.1770-5 / EBU Tech 3341/3342 official vectors (not redistributable test files; synthesized cases used); verify Hewitt and Plomp & Steeneken DOIs before linking.
