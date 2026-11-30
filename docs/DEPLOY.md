# Deployment, preview and rollback (Cloudflare Free)

**Target:** Cloudflare Workers **Static Assets** with no Worker script (`wrangler.jsonc`). Static asset requests are free and unlimited and never invoke Worker code (verified 2026-11-30, developers.cloudflare.com/workers/static-assets/billing-and-limitations, page dated 2026-11-12). Limits enforced by `scripts/audit-assets.mjs`: 25 MiB per file, 20,000 files per version (limits page dated 2026-11-25). No KV, R2, D1, Durable Objects, Workers AI or paid features are configured. Billing must stay disabled.

## Automatic (GitHub Actions)
- `CI` runs on every push and PR: typecheck, i18n parity, unit/reference tests, build + asset audit, Playwright e2e. Artifacts: `dist-<sha>` (30 days), test evidence.
- `Deploy` runs after `CI` succeeds on `main` (or manually via *Run workflow*): `npm ci && npm run build && npx wrangler deploy`, using repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
- Repository variable `LABSOUND_SITE_URL` sets canonical/hreflang URLs (until the owner registers a domain, it points at the workers.dev URL).

## Manual
```sh
npm ci && npm run build
CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… npx wrangler deploy           # production
CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… npx wrangler versions upload  # preview URL, no traffic shift
```

## Rollback
```sh
npx wrangler deployments list          # find the previous version id
npx wrangler rollback <version-id>     # instant rollback to a prior static version
```
Alternatively re-run the `Deploy` workflow on an older commit, or download an older `dist-<sha>` artifact and `wrangler deploy` it.

## Custom domain (owner action, not automated)
After the owner registers the domain (e.g. labsound.org) and adds it to Cloudflare: add `"routes": [{ "pattern": "labsound.org", "custom_domain": true }]` to `wrangler.jsonc`, set `LABSOUND_SITE_URL=https://labsound.org`, and redeploy. No DNS or registrar changes are made by automation.

## Maintenance
- Re-verify Cloudflare free-plan limits before major releases and update `scripts/audit-assets.mjs` and this file with the check date.
- Dependency updates: update lockfile, run the full suite, review `THIRD_PARTY_NOTICES.md`.
