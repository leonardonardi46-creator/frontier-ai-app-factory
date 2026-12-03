# FRONTIER AI App Factory — release and acceptance record

## Release status

**Application code and Cloudflare infrastructure are deployed from `main`.** The final automated CI and Workers Build both pass. The public `workers.dev` hostname is enabled; version preview URLs are explicitly disabled.

- Repository: https://github.com/leonardonardi46-creator/frontier-ai-app-factory
- Default/release branch: `main`
- Release code/config commit: `043b9d4ada51bf81f182bf812add6c9a7cb40904` (subsequent commits update release documentation only).
- Public app: https://frontier-ai-app-factory.n8k7btm4s6.workers.dev
- Worker: `frontier-ai-app-factory`
- Final Cloudflare Workers Build: `64872537-3023-4f26-b1bd-57fa6ef19a6e` — success
- Active Worker version: `f566ee6f-e339-450a-8f5c-20735301799b` — 100% traffic
- Final GitHub Actions run on the release config commit: `47021361071` — all steps successful

## GitHub integration

- PR #8: merged into `main` (merge commit `9b6863f1304a29d12ce9d9ac29b1c6e650c15777`).
- PR #10: merged into `main` (merge commit `32126be6088bcaed02f0a06d8eb4f6fbd97816f8`).
- PR #9: closed as superseded; no Containers resources were deployed.
- No open pull requests remain.
- GitHub Actions validates install, Prisma generation, lint, typecheck, unit tests, npm audit, Next.js build, Cloudflare artifact build, and D1/R2 `workerd` integration tests.
- A separate Vercel commit status has been failing because of the Vercel build-rate/plan limit. Vercel is not used by the target architecture and this external check did not prevent the authorized merge. No Vercel upgrade was made.

## Architecture

The production architecture uses GitHub and Cloudflare only:

- GitHub for source control, reviews, and CI.
- Standard Cloudflare Worker + OpenNext for the Next.js application.
- Cloudflare D1 (EU jurisdiction) as the only runtime relational database, using Prisma's D1 adapter.
- Private Cloudflare R2 bucket (EU jurisdiction) for project/chat attachments.
- NVIDIA NIM via the existing server-side Worker Secret `NVIDIA_API_KEY`.

There is no Neon/PostgreSQL runtime, Hyperdrive, Vercel deployment or Blob storage, Docker release, or Cloudflare Containers.

## Current Cloudflare resources

- Worker: `frontier-ai-app-factory`
- Public endpoint: https://frontier-ai-app-factory.n8k7btm4s6.workers.dev
- D1 database: `frontier-ai-app-factory-db`, EU jurisdiction.
- R2 bucket: `frontier-ai-app-factory-files-eu`, EU jurisdiction, private.
- Worker bindings: `DB` (D1), `FRONTIER_FILES` (R2), `ASSETS`, `FRONTIER_DB_DRIVER=d1`, `AI_PROVIDER=nvidia`, and `NVIDIA_API_KEY` (secret).
- Workers Build tracks `main`, with automatic builds enabled; production build is `npm run cf:build`, deploy is `npm run db:deploy && npx wrangler deploy`.
- `workers.dev`: enabled. Preview/version URLs: disabled both in `wrangler.jsonc` (`preview_urls: false`) and in the account setting.
- No custom domain or DNS route is configured.
- The previous default-jurisdiction R2 bucket remains unbound and untouched.
- The former Neon/PostgreSQL database remains intact as a rollback source and is not connected to the runtime.

## D1 migration and data verification

- Remote D1 migrations `0001_init.sql` and `0002_rate_limits.sql` are applied.
- The source database was retained unchanged during the copy. A deterministic table-by-table content comparison was performed after import.
- Final remote row counts:
  - User: 2
  - Session: 12
  - Project: 2
  - Requirement: 0
  - Checkpoint: 0
  - CopilotConversation: 2
  - CopilotMessage: 22
  - RateLimitBucket: 0
- Remote `PRAGMA foreign_key_check` returned no violations.
- Remote `PRAGMA integrity_check` is rejected by the current Cloudflare D1 API authorization path (`SQLITE_AUTH`). Do not claim a successful remote integrity check.

## Implemented functionality and safeguards

- Prisma schema and runtime persistence converted to SQLite/D1; PostgreSQL/Hyperdrive runtime path removed.
- Checkpoint save/restore uses atomic D1 batches.
- Atomic D1-backed request throttling for login, registration, Copilot chat, app generation, image generation, and NVIDIA connection tests. Only SHA-256 digests of identifiers are stored.
- Private R2 single/multipart upload, read, and delete routes are authenticated and project-scoped.
- CI/workerd integration covers D1, R2 single/multipart, authentication, JSON preferences, CRUD, checkpoints, and login rate limiting.
- Provider credentials remain in Cloudflare Worker Secrets; no secret values are committed or exposed.
- No new API token, paid-plan upgrade, public R2 domain, or changes to unrelated Workers.

## Remaining live acceptance limits

The release pipeline and deployment are verified, but a full interactive smoke test against the public URL has not been independently completed from this ChatGPT tool session: the available web fetcher cannot access this `workers.dev` hostname, and no authorized browser session is connected.

Consequently, do not claim these live tests are complete yet:
- Browser flow: home page, registration/login, project CRUD, Copilot, preview, and export.
- A live NVIDIA inference request through the Worker (the secret binding exists; its value was never read).
- A live disposable R2 upload/download/delete through the authenticated app route with SHA-256 comparison.
- A live rate-limit request through the public Worker.

The equivalent D1/R2 application paths are covered by the successful `workerd` integration suite, but that is not the same as a live external browser test. The app endpoint is configured and the deployment logs confirm the URL; browser-level acceptance is still a final manual verification.

## Official technical references

- Cloudflare Workers version URLs: https://developers.cloudflare.com/workers/versions-and-deployments/version-urls/
- Cloudflare Workers Builds: https://developers.cloudflare.com/workers/ci-cd/builds/
- Cloudflare D1: https://developers.cloudflare.com/d1/
- Cloudflare R2: https://developers.cloudflare.com/r2/
- OpenNext Cloudflare bindings: https://opennext.js.org/cloudflare/bindings
