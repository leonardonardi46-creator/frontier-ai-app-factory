# Cloudflare Workers migration

## Scope and safety

This migration branch is isolated from `main` and the existing Vercel PR. It starts from the verified application commit `04cbb3e86728a4e27a19c0512d85e04a009b4d86`. It does not change Production, migrate database records, create Cloudflare resources, or copy/delete user files.

The current path uses the OpenNext Cloudflare adapter because this is an existing Next.js application and the adapter is documented for maintaining existing Next.js projects. Cloudflare currently recommends vinext for new Next.js deployments, but vinext is in beta; revisit it only after the app's compatibility checks pass.

## Current configuration

- Worker entry: `.open-next/worker.js`
- Static assets: `.open-next/assets`, binding `ASSETS`
- Node compatibility: `nodejs_compat`
- Outbound public API fetches: `global_fetch_strictly_public` (required for the app's NVIDIA/OpenAI/Anthropic API calls)
- Compatibility date: `2026-12-02`
- Worker observability: enabled
- No Cloudflare account IDs, tokens, database credentials, or AI API keys are committed.

## Required verification before deployment

1. Run the GitHub Actions workflow `Cloudflare compatibility build`.
2. Resolve every build or dry-run error; a successful Next.js build alone is not sufficient.
3. Verify the preview compiler. The current app imports native `esbuild` in server routes and explicitly externalizes it. Native Node binaries and process spawning are not assumed to work in Workers. The `Run Preview` and AI generation compile paths must pass real Worker-runtime tests before production.
4. Configure a PostgreSQL connection. The existing Prisma PostgreSQL adapter can use the Workers Node.js compatibility socket APIs; Cloudflare Hyperdrive is recommended for connection pooling. Do not change or migrate the existing database during this phase.
5. Configure server-side secrets: `DATABASE_URL`, `APP_URL`, and the AI provider keys actually used by the app. Never add them to Git.
6. Private attachments currently use `@vercel/blob`. They remain an external dependency in this first compatibility phase. A later R2 migration must preserve private access, ownership checks, expiration, and large/multipart uploads; R2 presigned URLs do not support HTML-form POST multipart uploads.
7. Deploy only to a separate Workers preview/staging environment after all tests pass. Do not route a custom domain or change Production until explicit acceptance.

## Local commands

Install the adapter and Wrangler as development dependencies (this updates the local lockfile):

```bash
npm install --save-dev @opennextjs/cloudflare wrangler
npm run db:generate
npx opennextjs-cloudflare build
npx opennextjs-cloudflare preview
```

Deploying is intentionally not automated by the compatibility workflow. After a Cloudflare account, Worker, database connection, secrets, and preview compiler are configured and verified, deploy manually with:

```bash
npx opennextjs-cloudflare deploy
```

## Current known blockers

- No Cloudflare account connection or deployment credential is available to this automation session; resource creation and a live deployment cannot be claimed.
- The server-side native `esbuild` preview compiler is a runtime compatibility risk and is not yet verified in Workers.
- The Vercel Blob attachment store has not yet been replaced by R2.
- PostgreSQL/Prisma is configured in the app, but a Cloudflare Hyperdrive binding and production secret have not been provisioned.
