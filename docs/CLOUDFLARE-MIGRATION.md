# Cloudflare Containers migration

## Architecture

This branch uses Cloudflare Workers with the Durable Object Container API to run the existing Next.js standalone Docker image. It deliberately does not use OpenNext: the application needs a full Node.js process and native `esbuild` for its server-side preview compiler.

- Worker gateway: `cloudflare/worker.js`
- Container image: existing `Dockerfile`
- App port: `3000`
- Readiness probe: `GET /api/health`
- Container instance: `standard-1` (0.5 vCPU, 4 GiB RAM, 8 GB disk)
- Inactivity timeout: 10 minutes
- Outbound internet: enabled for PostgreSQL, AI APIs and temporary Blob storage
- Observability: enabled
- Durable Object namespace: `FRONTIER_APP`

The Worker forwards the original request to the container and preserves the external origin in `APP_URL` for the app's same-origin/CSRF checks. If a custom domain is added later, configure `APP_URL` to that canonical origin and use it consistently.

## Safety

- This branch is stacked on PR #8 and does not change `main` or Production.
- The compatibility workflow builds the Docker image and performs a Wrangler dry-run only. It never deploys.
- No Cloudflare account resources, billing plan, secrets, database, or user files are changed by these commits.
- No database migration or data copy is performed.

## Plan and cost

Cloudflare Containers are available on Workers Paid, not the Free plan. Workers Paid starts at USD 5/month and includes monthly Container allowances; additional active CPU, memory, disk and egress usage is billed separately. Review current Cloudflare pricing before enabling the service. This branch selects `standard-1` for the container and does not activate or purchase the plan.

## Required Cloudflare secrets

Configure these as Worker secrets (never commit them):

- `DATABASE_URL` — existing PostgreSQL connection string.
- `NVIDIA_API_KEY` — required for the default AI provider.
- `APP_URL` — optional canonical public origin; if omitted, the Worker uses the first request's origin when starting the container.
- `BLOB_READ_WRITE_TOKEN` — temporary existing private attachment storage dependency.
- Optional: `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `OLLAMA_BASE_URL`, and the model settings used by the app.

The Worker passes only the allowlisted application variables into the container. Do not pass the Cloudflare API token into the app container.

## Local verification and deployment

A Docker-compatible engine is required. Cloudflare's deployment flow builds and pushes the image from the Dockerfile.

```bash
npm ci
npm run cf:build
npm run cf:preview
```

After the Workers Paid plan is active, Cloudflare resources are authorized, secrets are configured, and the preview is accepted, deploy with:

```bash
npm run cf:deploy
```

The first deployment can take several minutes while Cloudflare provisions the container. The Worker may respond before the container is ready; the gateway retries the health endpoint before forwarding traffic.

## Remaining provider dependency

The application still uses `@vercel/blob` for private attachments. This does not prevent the app itself from running on Cloudflare Containers, but it means attachment storage is not yet fully migrated away from Vercel. A separate R2 migration must preserve project ownership checks, private access, streaming downloads, expiration, and large/multipart uploads before the Vercel Blob dependency can be removed.

## Current blockers

- No Cloudflare account connection or deployment credential is available in this session; no live deployment is claimed.
- Workers Paid activation and its cost require the account owner's approval.
- Cloudflare Worker secrets and the existing PostgreSQL connection must be configured.
- The GitHub Actions Docker build and Wrangler dry-run must pass before deployment.
- R2 replacement remains a separate phase; Vercel Blob is still used for private attachments.
