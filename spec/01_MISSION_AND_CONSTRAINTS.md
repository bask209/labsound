# 01 — Mission and constraints

## Vision

LabSound is a contemporary interactive science museum, audio laboratory, listening game and open educational resource. Its purpose is to answer three different questions: **what can we measure, what can we visualize, and what can we actually hear?** It must never conflate those answers. A casual listener should enjoy it immediately; a signal processing PhD should find it worth investigating and teaching from. Aim for the visual polish of a premium cultural institution, the immediacy of a music player, and the rigor of a reproducible engineering experiment.

Working tagline: “See sound. Hear the difference.” Spanish editorial equivalent: “Mira el sonido. Escucha la diferencia.” These are provisional branding choices, not registered marks. Candidate domain labsound.org; no assumption of availability or ownership. Do not use final domain in production configs until owner provides it.

## Hard constraints

- REQ-01: All original project code Apache-2.0, public-source-ready. Keep notices and separate licenses for third-party code, models, datasets and recordings. No ads, affiliate links, subscriptions, paid features or mandatory accounts. No purchase recommendations as a business model.
- REQ-02: All production computation client-side. Static hosting through Cloudflare Free, no paid services, API keys, model endpoints, upload services, storage or backend requirements. Domain fee only required recurring expense. Avoid enabling billing. Free allowances are not eternal guarantees; verify at deployment.
- REQ-03: CPU-only development host. No CUDA, no personal RTX 5080, no remote training GPU, no paid compute. Browser WebGPU is visitor-side enhancement. Local model training must be reproducible and feasible on host CPU/RAM. No dependency on model APIs in product (coding agent services are separate).
- REQ-04: EN and ES at launch, full content and feature parity, including expert explanations, audio safety, technical errors, navigation, science and metadata. Language-independent scientific engine. Static localized routes.
- REQ-05: Maximum achievable fidelity, no unnecessary application-level degradation. Native-rate immutable reference decode, explicit processing, common playback chain, honest DAC support. Standard browser cannot guarantee bit-perfect exclusive output or native DSD. Optional companion research only unless separately approved; don't market it as shipped.
- REQ-06: User audio never uploaded; local processing, local results, export/delete controls; no hidden telemetry. No mandatory microphone permission. No automatic indexing of private files or filenames in URLs.
- REQ-07: Accessible normal navigation; optional immersive 3D, not a required game to reach tools. Real data for scientific visuals; illustrative data labeled. Every critical task works without WebGPU. No audible autoplay.
- REQ-08: Scientific neutrality; publish methodology and limitations. Distinguish codec, signal representation, provenance, measurable error, modeled audibility, demonstrated discrimination and preference. Never assert a format or hardware always sounds better.

## Priority order when requirements conflict

Hearing safety, privacy, license compliance and truthful scientific claims are hard gates. Audio continuity and integrity take priority over GPU visuals. Accessible fallback and bilingual parity take priority over decorative scope. Prefer evidence-driven, maintainable solutions over unnecessary architecture. Within these gates maximize creative quality. Do not use simulated data as a substitute for working experiments.

## Scope boundaries

Browser release: all major museum rooms, audio comparison and listening tests, format support matrix, local ML with meaningful validated contribution, local history and audio diagnostics. Staged releases may initially include fewer completed exhibits, but never advertise unimplemented ones. Optional future native companion is a distinct deliverable with real hardware and security tests. No accounts, leaderboards, medical diagnosis, server audio storage, social network, streaming service or monetization. Public deployment requires owner approval; local build and preview do not.
