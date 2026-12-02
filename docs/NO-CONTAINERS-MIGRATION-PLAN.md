# FRONTIER — Cloudflare Workers migration without Containers

Status: CI fully green on commit 6e4297a (including local workerd integration); remote acceptance remains blocked by missing Hyperdrive and disabled R2 (2026-12-02)
Branch: `cloudflare/workers-no-containers`
Base: PR #8 feature head `bdc28ea1cfb7d153e0fcffc26cd61a4bc6e88637`

## Decision

Do not use Cloudflare Containers, Docker images, or container-backed Durable Objects.

The candidate runtime is the existing Next.js App Router application on standard Cloudflare Workers using OpenNext. Keep PostgreSQL as the authoritative database and Vercel Blob as the authoritative attachment store during the initial hosting migration.

## Implemented on this branch

- OpenNext adapter and Wrangler configuration for standard Workers; no Containers binding or container Durable Object declaration.
- Browser-side preview compilation using `esbuild-wasm`; the native `esbuild` compiler is no longer used in the Worker request path.
- A restrictive preview iframe sandbox and server-side validation of self-contained TSX.
- Hyperdrive binding support in the Prisma client. The client is created per database operation, as recommended for edge runtimes; Prisma Client is generated with `runtime = "workerd"`.
- CI local workerd tests use the isolated PostgreSQL service through Wrangler's `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` override.
- CI runs lint, typecheck, unit tests, dependency audit, Next.js build, application integration tests, OpenNext build, Wrangler dry-run, and local workerd integration. No deployment command is part of CI.

## Database connection requirements

Cloudflare Workers cannot open arbitrary direct TCP connections to an external PostgreSQL host. The deployed Worker must use a real Cloudflare Hyperdrive configuration.

`wrangler.jsonc` contains a syntactically valid placeholder ID only so the branch can build and run local tests. Before any Cloudflare deployment, replace it with the ID of a real Hyperdrive configuration connected to the existing PostgreSQL database. Do not copy production credentials into Git or commit a connection string.

For local Wrangler tests, set `CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE` to an isolated test database URL. This bypasses Hyperdrive pooling locally; it tests Worker runtime compatibility, not the deployed Hyperdrive connection pool. A remote Hyperdrive staging test remains required.

## Storage and service decisions

| Concern | Target / status |
|---|---|
| Next.js app and API | OpenNext on standard Cloudflare Workers |
| Static assets | OpenNext assets binding |
| PostgreSQL | Existing PostgreSQL database through Hyperdrive; actual Hyperdrive resource/ID not yet configured |
| ORM | Prisma 7 with `@prisma/adapter-pg`; local workerd path under CI validation |
| AI providers | Existing server-side provider layer; secrets must be set as Worker secrets |
| User-generated code preview | Browser-side `esbuild-wasm`; requires browser verification on the deployed preview URL |
| Attachments | Keep private Vercel Blob; no object migration performed |
| Backups | Private R2 destination only after R2 activation and a complete inventory; no transfer performed |
| Containers | Prohibited for this migration |

## Verified acceptance status

- [x] Dependency installation and lockfile audit (zero high-severity vulnerabilities on the tested lockfile).
- [x] ESLint and TypeScript checks.
- [x] Unit tests, including browser-WASM preview compilation and import rejection.
- [x] Next.js production build.
- [x] Application integration tests against isolated PostgreSQL on Node.js.
- [x] OpenNext Worker build and Wrangler dry-run; generated Worker bundle was accepted by Wrangler.
- [x] Local workerd integration with Hyperdrive binding and Prisma's `workerd` generated runtime: GitHub Actions run 139 passed all 15 steps on commit `6e4297a8206a8006e711665f60bdbbd663649e81`. This validates the local override and Worker runtime, not a remote Hyperdrive resource.
- [ ] Browser-level preview test of the WASM worker and sandbox iframe. The latest Vercel deployment attempt for this PR was rejected by the account's daily deployment limit; no Cloudflare staging URL exists yet.
- [ ] Create and verify a real Hyperdrive configuration using the existing database endpoint and credentials. Cloudflare account inspection on 2026-12-02 returned zero Hyperdrive configurations.
- [ ] Remote Hyperdrive staging test against isolated/non-production database data.
- [ ] Verify AI provider requests using a non-production Worker secret.
- [ ] Verify private Vercel Blob attachment read path in the Worker runtime.
- [ ] R2 activation, private bucket, synthetic upload/download SHA-256 and restore test. Cloudflare API returned error 10042: R2 must first be enabled through the Cloudflare Dashboard.
- [ ] Full staging acceptance and rollback rehearsal.

## Current external blockers (verified 2026-12-02)\n\n- Cloudflare Hyperdrive list is empty (0 configurations). A real database endpoint and credentials must be provisioned securely before remote Worker database testing.\n- Cloudflare R2 is not enabled; its API refuses bucket listing with error 10042 and instructs enabling R2 in the Dashboard. No bucket or object transfer exists.\n- Vercel's deployment bot rejected the PR deployment because the account exceeded the free daily deployment quota (`api-deployments-free-per-day`). The existing Vercel source deployment remains the rollback origin; no plan upgrade was performed.\n- The VM's `/data` volume and `/tmp` tmpfs were both full during inspection. No local build/install was started and no files were deleted to make space.\n\n## Data and cutover invariants

- No production database migrations, schema changes, or data copies as part of this hosting migration.
- No deletion, overwrite, renaming, or revocation of Vercel Blob objects or source backups.
- No real backup transfer until the destination bucket exists, is private, and has been tested with a synthetic object.
- For every migrated object, verify size and SHA-256 from source and destination; reconcile Blob objects against all attachment references in PostgreSQL.
- Never put secret values in Git, CI logs, browser bundles, or chat.
- No merge to `main`, production deployment, DNS cutover, paid-plan activation, or destructive cleanup without the required explicit approval. Keep Vercel intact as rollback origin.

## Official technical references

- Cloudflare OpenNext bindings: https://opennext.js.org/cloudflare/bindings
- OpenNext database guidance: https://opennext.js.org/cloudflare/howtos/db
- Cloudflare Hyperdrive local development: https://developers.cloudflare.com/hyperdrive/configuration/local-development/
- Cloudflare Hyperdrive with PostgreSQL: https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/
- Cloudflare Hyperdrive with Prisma: https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-drivers-and-libraries/prisma-orm/
