# R2 private attachment storage migration

## Status

Design and acceptance criteria only. The current application continues to use private Vercel Blob. Do not remove `@vercel/blob`, change the current upload route, or switch the default storage provider until the R2 implementation passes the acceptance checks below and a real Cloudflare R2 bucket is configured.

## Existing behavior that must be preserved

The current attachment flow is implemented in:

- `src/components/AIChatPanel.tsx` — browser upload, progress, pending attachment state, and delete action.
- `src/app/api/projects/[projectId]/ai/files/route.ts` — same-origin check, authenticated user, project ownership/admin authorization, upload authorization, and delete.
- `src/lib/ai/attachments.ts` — private object retrieval, stream cancellation, content-type handling, bounded text/PDF/image extraction.
- `src/lib/schemas.ts` — attachment reference validation.

Logical object names currently use `chat/{projectId}/{randomId}-{safeFilename}`. Preserve this key shape during the first R2 rollout so existing message references remain meaningful. Every operation must continue to verify that the key belongs to the requested project; never trust a client-supplied bucket, account, or arbitrary object key.

## Target architecture

Use a private Cloudflare R2 bucket through its S3-compatible API from the existing Node.js application container. Keep storage credentials server-only:

- `R2_ACCOUNT_ID`
- `R2_ACCESS_KEY_ID`
- `R2_SECRET_ACCESS_KEY`
- `R2_BUCKET_NAME`

Construct the S3 endpoint from the configured account ID and use the R2 region value `auto`. Do not expose credentials to browser JavaScript, the Worker response, logs, or generated client bundles. Do not enable public bucket access or publish object URLs.

Use short-lived presigned requests for browser-to-R2 transfer. The application API must first authenticate the user, check same-origin, and verify project ownership before issuing any upload authorization. Presigned GET access must be short-lived and issued only after the same ownership checks. AI attachment reads should use the server-side S3 client and preserve streaming/bounded reads rather than downloading unbounded objects into memory.

## Upload protocol

Support both small single-part uploads and multipart uploads. Do not silently reduce the current 5 TiB maximum to a smaller limit without an explicit product decision.

1. Validate filename, content type, declared size, project ownership, and a server-generated key.
2. For small files, create a short-lived presigned PUT URL with the intended content type and required checksum headers.
3. For large files, create an S3 multipart upload; presign each part; return the upload ID and part URLs; accept only the expected part numbers and ETags at completion.
4. Abort incomplete multipart uploads on explicit cancellation and configure a bucket lifecycle rule to clean up abandoned multipart uploads.
5. On completion, verify the resulting object with HeadObject (size and content type) before returning an attachment reference.
6. Keep the existing maximum of 10 attachments per message and preserve visible upload progress in the UI.

The API must prevent replay across projects, prevent completion of an upload created for a different key, and reject path traversal, malformed keys, unexpected part numbers, and size-limit violations.

## Delete and read behavior

- Delete: authenticate, check same-origin, confirm project ownership/admin role, validate the `chat/{projectId}/` prefix, then delete the exact object.
- AI read: check the same project prefix, use GetObject, inspect ContentLength and ContentType, and stream only within the existing per-format limits.
- Preserve current text/PDF/image allowlists, 256 KiB text read cap, 10 MiB PDF cap, 4 MiB per-image cap, 8 MiB aggregate image cap, and PDF page/text extraction bounds.
- Cancel unused streams and handle missing objects as a clear attachment retrieval error.
- Keep objects private; never return a permanent public URL.

## Existing object migration and cutover

No data copy or Vercel Blob deletion is authorized by this design document.

For a later migration:
1. Inventory source blobs and record pathname, size, content type, and source identifier.
2. Copy each object to the identical R2 key without deleting or changing the source.
3. Verify destination size and SHA-256 against the source bytes; record per-object success/failure in an immutable migration manifest.
4. Run dual-read validation or a controlled shadow-read comparison while Vercel remains authoritative.
5. Switch new uploads to R2 only after upload, multipart, download, delete, ownership, and failure-path tests pass in staging.
6. Keep Vercel objects intact through a rollback window. Do not bulk-delete or revoke the Vercel token as part of cutover.
7. Remove Vercel Blob code and secrets only in a separate reviewed change after confirming no live message references depend on Vercel objects.

## Required automated tests

- Unauthenticated, cross-origin, non-owner, and non-admin cross-project requests are denied.
- Admin access follows the existing application authorization policy.
- Upload tickets cannot be replayed for another project or object key.
- Single-part and multipart upload completion, abort, retry, and invalid ETag/part handling.
- Zero-byte, maximum-size, over-limit, incorrect MIME type, and missing-object cases.
- Private read streaming, content type, bounded reads, and stream cancellation.
- Delete only removes the authorized object's exact key.
- Existing attachment references still resolve during the migration compatibility window.
- Unit tests use an S3-compatible test double or isolated local service; staging tests use a dedicated non-production R2 bucket.
- No production credentials or real user files are used in CI.

## Deployment prerequisites and stop conditions

A Cloudflare account owner must create/authorize the R2 bucket and issue a narrowly scoped S3 token with only the required object read/write/list permissions for that bucket. Store credentials as Worker/container secrets; never commit them. Configure an object lifecycle policy for expiration and abandoned multipart cleanup.

Do not deploy, migrate data, change the production storage provider, delete Vercel blobs, or activate paid services automatically. A real R2 integration test requires the account, bucket, and credentials; CI passing without those proves only code/build behavior, not live R2 availability.
