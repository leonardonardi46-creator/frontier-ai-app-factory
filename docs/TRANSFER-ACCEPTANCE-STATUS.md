# FRONTIER transfer acceptance status

Snapshot date: 2026-12-02 (UTC)
Target branch: `cloudflare/migration-opennext`
Scope: evidence ledger only; this file does not authorize deployment, paid-plan activation, data deletion, or production cutover.

## Verified repository state

- PR #8 is open, not merged; base: `main`; head: `bdc28ea1cfb7d153e0fcffc26cd61a4bc6e88637`.
- PR #9 is open, draft, not merged; base: PR #8 branch `style/gta6-gradient-3d-frontier-wordmark`; head at inspection: `2992533518d281796556f5c0226274be94441e21`.
- PR #9 pull-request CI run for that head completed successfully. Its verify job passed npm ci, Prisma generate/deploy, lint, typecheck, unit tests, high-severity npm audit, production build, and integration tests.
- A successful CI run proves repository checks only. It does not prove a live Cloudflare deployment, production database connectivity, or R2 availability.

## Verified Vercel state

- Vercel project: `frontier-ai-app-factory`; project API reported `live: false`.
- Latest Vercel deployment inspected: state `READY`, target `null` (not a Production deployment); source branch `cloudflare/migration-opennext`, commit `2117d245d849f3e719712d71e9c1cdbadd1d4bba`.
- Connected Blob store: `frontier-ai-app-factory-blob`; access is private; status available; quota not exceeded; token not expired.
- Blob store metadata at inspection reported `count: 0` and `size: 0`. Treat this as a provider metadata snapshot, not yet as a completed object-by-object inventory. Before asserting there are no source objects to migrate, obtain a direct exhaustive listing and reconcile it with all attachment references stored in the database.
- Environment variable names and targets were inspected without decrypting secrets. No secret values are recorded here.

## Verified execution access

- The linked Desktop Commander device `instabox-frontiercloud` was offline at inspection (last seen approximately two hours earlier). No VM-side commands, database inspection, file inventory, or migration were executed in this session.
- No Cloudflare account/R2 management connector was available in the connected tool set. No R2 bucket or S3 credentials were created or inspected.

## Acceptance gates still open

1. Reconnect the authorized InstaBox/Desktop Commander device and inspect the actual deployed source, database endpoint, and application state read-only.
2. Identify the authoritative PostgreSQL database and verify a consistent backup, schema, row counts, ownership relationships, and restore procedure.
3. Directly enumerate all Vercel Blob objects and reconcile object keys with attachment references. If the exhaustive inventory and reference audit both prove zero, record a zero-object migration with evidence; otherwise copy every referenced object to private R2 and compare SHA-256, size, and content type.
4. Implement and test R2 upload, multipart upload, private reads, signed access, deletion, project authorization, cleanup lifecycle, and rollback. Keep Vercel Blob intact until acceptance.
5. Provision an isolated non-production R2 bucket and Cloudflare staging environment after account-owner authorization; store credentials only as server secrets.
6. Verify container-to-PostgreSQL connectivity, AI provider calls, authentication/session behavior, uploads/downloads, and failure recovery in staging.
7. Verify backups and perform a restore test from the destination infrastructure.
8. Obtain explicit approval for any paid Cloudflare plan, production deployment, DNS/domain cutover, PR merge, or removal of Vercel resources.
9. After approved cutover, run post-cutover checks and only then consider the transfer complete.

## Safety invariants

- Do not overwrite or delete source data during transfer.
- Do not log, commit, or expose credentials.
- Do not merge PR #8 or PR #9 into `main` or deploy Production without explicit approval.
- Do not claim completion from CI success, a Wrangler dry-run, or a zero-count provider summary alone.
