# Security policy

## Supported deployment

The actively tested candidate is the isolated staging deployment on `feat/staging-deploy-pipeline`. Production deployment remains disabled until a separately approved release.

## Reporting a vulnerability

Do not publish credentials, tokens, private attachments, or exploit details in public issues. For this private repository, use GitHub's private vulnerability reporting / Security Advisories when enabled, or contact the repository owner privately through GitHub.

Include the affected component, impact, reproducible steps, and any relevant sanitized logs. Do not include live secrets or personal data.

## Operational security requirements

- Store database URLs, Cloudflare tokens, NVIDIA keys, and connector credentials only in managed secrets.
- Keep the Neon database and R2 attachment buckets private.
- Keep `PLUGIN_ENCRYPTION_KEY` stable and backed up securely. It must be 32 random bytes encoded as 64 hexadecimal characters. Rotating it without re-encrypting stored credentials makes existing plugin connections unreadable.
- Use least-privilege tokens for GitHub, Dropbox, and Shopify. Disconnect unused integrations.
- Custom OpenAPI integrations are limited to HTTPS endpoints and GET operations. Treat remote API responses and file contents as untrusted data.
- Never enable production deployment or change production resources as part of staging verification.
- Review dependency audit findings and Cloudflare/Neon security advisories before each production release.
