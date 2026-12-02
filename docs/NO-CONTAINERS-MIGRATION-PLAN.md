# FRONTIER — Cloudflare Workers migration without Containers

Status: implementation plan / acceptance gates (2026-12-02)
Branch: `cloudflare/workers-no-containers`
Base: PR #8 feature head `bdc28ea1cfb7d153e0fcffc26cd61a4bc6e88637`

## Decision

Do not use Cloudflare Containers, Docker images, or container-backed Durable Objects.

The candidate application runtime is the Cloudflare OpenNext adapter on standard Cloudflare Workers. This preserves the existing Next.js App Router application instead of rewriting it as a static SPA. The Cloudflare documentation lists App Router, Route Handlers, RSC, SSR, SSG, streaming, and Server Actions as supported by OpenNext. The adapter runs Next.js Node.js runtime APIs through Workers' Node.js compatibility layer.

This is a candidate target, not an accepted production deployment. It must pass the runtime gates below before any data or traffic cutover.

## Why this path

- Current app is Next.js 16.4.6 with App Router and dynamic Route Handlers.
- Current server code uses Prisma 7 with `@prisma/adapter-pg` and `pg`; Cloudflare Hyperdrive documents support for node-postgres and Prisma/PostgreSQL on Workers.
- Cloudflare recommends vinext for new applications, but this repository is an existing Next.js application. OpenNext is the documented maintenance/migration adapter; do not switch frameworks in the same migration.
- Keep PostgreSQL as the authoritative database. Do not migrate, recreate, or alter its schema as part of the hosting move.
- Keep Vercel Blob as the attachment source of truth until R2 is enabled and a complete object/reference inventory plus byte-level verification is available.

## Known runtime blocker requiring a tested solution

`src/lib/preview.ts` imports `esbuild` and calls its native Node package to compile user-generated React code. Cloudflare Workers do not provide a general-purpose child-process/native-addon environment. This endpoint is business-critical: the AI builder uses it to validate generated code and the preview API uses it to compile code for the browser.

Do not simply deploy the current dependency and assume it works. Before the Worker runtime can be accepted, implement and test one of these approaches:

1. Replace the server-side compiler with a Workers-compatible WebAssembly implementation (for example, esbuild-wasm) and prove that the WASM asset is bundled/loaded correctly under workerd, including compile errors, dependency allowlisting, request limits, and concurrency; or
2. Move compilation behind a separately secured, isolated build service with strict authentication, resource limits, timeouts, per-user/project authorization, and no shared writable filesystem.

The first option is preferred if it passes runtime tests. The second option is not to be provisioned without a separate security and cost review.

## Target components

| Concern | Target |
|---|---|
| Next.js app and API | OpenNext on standard Cloudflare Workers |
| Static assets | OpenNext assets binding |
| PostgreSQL | Existing PostgreSQL database; Hyperdrive after endpoint/region and credentials are validated |
| ORM | Existing Prisma schema and adapter, tested under workerd before acceptance |
| AI providers | Existing server-side provider layer; secrets set only as Worker secrets |
| User-generated code preview | Workers-compatible compiler or isolated compiler service; current native esbuild is not assumed compatible |
| Attachments | Keep private Vercel Blob initially; migrate to private R2 only after R2 activation and exhaustive inventory |
| Backups | Private R2 destination, immutable object keys, streaming transfer, SHA-256 verification, download/restore test |
| Containers | Prohibited for this migration |

## Required runtime work

- Add the OpenNext adapter and Wrangler configuration without any `containers` or container Durable Object declarations.
- Preserve the current `next build` development workflow and use the adapter's documented build/preview workflow for Workers.
- Verify all route handlers that use Node.js APIs, especially authentication, bcrypt, Prisma, AI provider calls, attachment reads, and preview compilation.
- Ensure environment variables are read only server-side. Never place secret values in Git, CI logs, browser bundles, or chat.
- Use Workers observability (logs and traces) with redaction of tokens, prompts containing private data, and database credentials.
- Configure a separate non-production Worker environment and isolated test data before any live database writes.
- Keep Vercel available as the rollback origin until the Cloudflare deployment has passed the acceptance window.

## Data and cutover invariants

- No production database migrations or data copies as part of the initial runtime validation.
- No deletion, overwrite, renaming, or revocation of Vercel Blob objects or source backups.
- No real backup transfer until the destination bucket exists, is private, and has been tested with a synthetic object.
- For every migrated object, verify size and SHA-256 from source and destination; record results in a manifest.
- Reconcile Blob objects against all attachment references in PostgreSQL before declaring migration complete.
- Do not claim a successful migration based on a build, dry-run, or deployment status alone.
- No merge to `main`, production deployment, DNS cutover, paid-plan activation, or destructive cleanup without the required explicit approval.

## Acceptance gates

1. **Dependency/build gate:** OpenNext build and Wrangler dry-run succeed on the exact lockfile; no Containers declarations remain in the target config.
2. **Runtime compatibility gate:** workerd smoke tests pass for authentication/session, Prisma reads/writes against isolated PostgreSQL, AI provider request, attachment access, and preview compilation.
3. **Security gate:** unauthenticated, cross-origin, cross-user, and cross-project tests are denied; secrets stay server-side; upload/download authorization and size limits pass.
4. **Storage gate:** R2 is enabled, private bucket exists, synthetic upload/download SHA-256 matches, and rollback leaves the source unchanged.
5. **Backup gate:** every required encrypted FRONTIER archive and manifest is inventoried and transferred without local duplication; download and restore verification pass.
6. **Staging gate:** full end-to-end application test passes on a separate Worker with non-production resources.
7. **Cutover gate:** owner explicitly approves merge, production deployment, domain/DNS change, and any paid usage. Vercel remains intact for rollback until post-cutover acceptance.

## Verified baseline facts

- PR #8 is open and unmerged; its head is the base of this branch.
- PR #9 is the earlier draft Containers implementation and is not used as this branch's base.
- The current app imports native `esbuild` in the preview path.
- The current app uses PostgreSQL/Prisma and Vercel Blob for private attachments.
- R2 was not enabled at the last account inspection. No R2 bucket or object transfer is claimed.
- The connected InstaBox volume `/data` was 100% used with approximately 181 MB free at the last read-only check. Do not stage backup copies there.

## Official technical references

- Cloudflare OpenNext adapter: https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/
- OpenNext Cloudflare adapter and supported Next.js versions: https://opennext.js.org/cloudflare
- Cloudflare Hyperdrive with node-postgres: https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-drivers-and-libraries/node-postgres/
- Cloudflare Hyperdrive with Prisma/PostgreSQL: https://developers.cloudflare.com/hyperdrive/examples/connect-to-postgres/postgres-drivers-and-libraries/prisma-orm/
