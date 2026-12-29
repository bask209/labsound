# Deployment, preview and rollback (Cloudflare Free)

**Target:** Cloudflare Workers **Static Assets** with no Worker script (`wrangler.jsonc`). Static asset requests are free and unlimited and never invoke Worker code (verified 2026-11-30, developers.cloudflare.com/workers/static-assets/billing-and-limitations, page dated 2026-11-12). Limits enforced by `scripts/audit-assets.mjs`: 25 MiB per file, 20,000 files per version (limits page dated 2026-11-25). No KV, R2, D1, Durable Objects, Workers AI or paid features are configured. Billing must stay disabled.

## Automatic (GitHub Actions)
- `CI` runs on every PR and every push to `main`. One job does typecheck, i18n parity, unit/reference tests, build and asset audit, and keeps the build as `dist-<sha>` (30 days). Then eleven parallel jobs run the browser tests on that same build: Chromium in four parts, Firefox in three, WebKit in four. The parts only divide the work; every test runs once per engine. Evidence is kept per part for 14 days.
- `Deploy` runs after `CI` succeeds on `main` (or manually via *Run workflow*): it takes the `dist-<sha>` build that CI tested and runs `npx wrangler deploy`, using repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
- Before publishing, `scripts/deploy/keep-previous.mjs` copies the hashed script files of releases from the last 14 days into the new one, so a tab opened before the deployment keeps working. `/releases.json` lists them with their hashes.
- After publishing, `scripts/deploy/check-live.mjs` waits for the new version to spread, then checks every page, the security headers, every hashed file, the share images and the 404 page. If it fails, the Deploy run is red: look at the list, then roll back if visitors are affected.
- Repository variable `LABSOUND_SITE_URL=https://labsound.org` sets canonical/hreflang URLs.

## Manual
```sh
npm ci && npm run build
CLOUDFLARE_API_TOKEN=… CLOUDFLARE_ACCOUNT_ID=… npx wrangler deploy           # production
# preview URLs are disabled; test locally with npm run preview
```

## Rollback
```sh
npx wrangler deployments list          # find the previous version id
npx wrangler rollback <version-id>     # instant rollback to a prior static version
```
Then check the result: `gh run download <CI run> -n dist-<sha> -D dist` for the version you went back to, and `node scripts/deploy/check-live.mjs`. The `Deploy` workflow refuses commits that are not the tip of `main`, so it cannot be used to go back. For a lasting fix, revert the commit on `main`.

## Custom domain
labsound.org (registered by the owner, zone active on the owner's Cloudflare account) and www.labsound.org are attached to the Worker as **Workers Custom Domains** (free): declared in `wrangler.jsonc` `routes` and created via the API on 2026-11-30. Cloudflare manages the DNS records and TLS certificates. `LABSOUND_SITE_URL=https://labsound.org` (repository variable) sets canonical/hreflang/sitemap URLs. The workers.dev URL and preview URLs are disabled (`workers_dev: false`, `preview_urls: false`): the site is served only on labsound.org and www.labsound.org.

## Maintenance
- Re-verify Cloudflare free-plan limits before major releases and update `scripts/audit-assets.mjs` and this file with the check date.
- Dependency updates: update lockfile, run the full suite, review `THIRD_PARTY_NOTICES.md`.
