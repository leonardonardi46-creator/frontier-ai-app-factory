# FRONTIER — Cloudflare Workers release and acceptance record

Status: implementation and Cloudflare deployment completed; public workers.dev hostname enabled for application testing/release. Browser-level live acceptance and final GitHub integration are still to be verified.
Branch: `cloudflare/workers-no-containers`
Previous feature base: PR #8 head `bdc28ea1cfb7d153e0fcffc26cd61a4bc6e88637`

## Architecture decision

Use GitHub and Cloudflare only for the application source, CI, runtime, relational database, and object storage.

- GitHub repository and GitHub Actions for source control, reviews, and CI.
- Standard Cloudflare Worker using OpenNext for the Next.js application.
- Cloudflare D1 (EU jurisdiction) as the only runtime relational database, through Prisma's D1 adapter.
- Private Cloudflare R2 bucket (EU jurisdiction) for project/chat attachments.
- NVIDIA NIM through the existing server-side Worker Secret `NVIDIA_API_KEY`.
- No Neon/PostgreSQL runtime, Hyperdrive, Vercel deployment or Blob storage, Docker release, or Cloudflare Containers.

## Current deployed resources

- Worker: `frontier-ai-app-factory`
- Public endpoint: https://frontier-ai-app-factory.n8k7btm4s6.workers.dev
- Worker version deployed at 100%: `075a45be-21e9-4388-8df8-ce98972a0cdf`
- Build ID: `0460bd23-3427-4e11-a2ec-b02c5bfd6c72`
- D1 database: `frontier-ai-app-factory-db`, EU jurisdiction.
- R2 bucket: `frontier-ai-app-factory-files-eu`, EU jurisdiction, private.
- Worker bindings: D1 `DB`, R2 `FRONTIER_FILES`, static `ASSETS`, `FRONTIER_DB_DRIVER=d1`, `AI_PROVIDER=nvidia`, and existing secret `NVIDIA_API_KEY`.
- Worker subdomain: enabled; preview URLs: disabled; no custom domain or DNS route.
- The old default-jurisdiction R2 bucket remains unbound and untouched.
- The former Neon/PostgreSQL database remains intact as a rollback source and is not connected to the runtime.

## Implemented and verified

- Migrated application persistence to Prisma D1; removed the PostgreSQL/Hyperdrive runtime path.
- Converted the canonical Prisma schema to SQLite/D1 and made D1 SQL migrations the deployment source of truth.
- Applied remote D1 migrations `0001_init.sql` and `0002_rate_limits.sql`.
- Copied existing application records from the former database to D1 without deleting or modifying the source. Table-by-table deterministic content equality was checked after import; zero orphaned foreign-key rows and valid JSON preferences were reported.
- Production D1 row counts after migration: User 2, Session 12, Project 2, Requirement 0, Checkpoint 0, CopilotConversation 2, CopilotMessage 22.
- Added atomic D1-backed request throttling for login, registration, Copilot chat, app generation, image generation, and NVIDIA connection tests. Only SHA-256 digests of identifiers are stored.
- Bound private EU R2 storage; application routes implement authenticated, project-scoped single/multipart upload, read, and delete.
- Added CI/workerd integration coverage for D1, R2 single/multipart, auth, JSON preferences, CRUD, checkpoints, and login rate limiting.
- Current pre-release GitHub Actions run `47018146539` completed successfully; Cloudflare Worker build check completed successfully on commit `49efd37b740589a00d53dd175db2f483c15f6ac6`.
- Worker deployment `075a45be-21e9-4388-8df8-ce98972a0cdf` is active at 100% traffic.

## Release and remaining acceptance checks

- [x] GitHub Actions CI on the current implementation head.
- [x] Cloudflare Worker build and deployment.
- [x] D1 and R2 bindings present in the deployed Worker.
- [x] workers.dev enabled for the Worker; previews remain disabled.
- [ ] Browser-level smoke test of the public app (home page, registration/login, project CRUD, Copilot, preview, export).
- [ ] Live NVIDIA request using the existing Worker Secret; never read or expose the secret value.
- [ ] Live R2 upload/download/delete test with a disposable synthetic object and SHA-256 comparison.
- [ ] Confirm rate-limit response behavior on the live Worker without creating excessive traffic.
- [ ] Complete GitHub PR dependency sequence and verify the final release branch.
- [ ] Update Cloudflare Workers Build branch to the final release branch and verify a clean deployment from that branch.

A previous remote D1 `PRAGMA integrity_check` call was rejected by the connector/API authorization path. Do not claim a conclusive remote D1 integrity-check result based on that attempt. CI's local workerd tests and successful remote migrations are separate evidence.

## CI and external status

The current GitHub Actions CI run is green. The combined GitHub status also contains a failed external Vercel status caused by the account's Vercel build-rate/plan limit. Vercel is not used by the target architecture and no Vercel plan upgrade is intended. Do not weaken GitHub branch protection or misrepresent this external status as passing.

## Data, privacy, and rollback invariants

- Keep the former database intact until the D1 migration and application acceptance are complete.
- Do not delete, overwrite, or expose any existing R2 objects or legacy storage.
- Keep D1 and R2 private; no public R2 domain.
- Keep provider credentials in Worker Secrets; never put secret values in Git, CI logs, browser bundles, or chat.
- Use only disposable test records/objects for live acceptance and remove only the exact resources created by the test.
- No paid-plan upgrade, new API token, DNS cutover, or changes to unrelated Workers.
- The workers.dev application URL is publicly reachable; application authentication and rate limits must remain enabled.

## Official technical references

- Cloudflare OpenNext bindings: https://opennext.js.org/cloudflare/bindings
- Cloudflare D1: https://developers.cloudflare.com/d1/
- Cloudflare R2: https://developers.cloudflare.com/r2/
- Cloudflare Workers Builds: https://developers.cloudflare.com/workers/ci-cd/builds/
