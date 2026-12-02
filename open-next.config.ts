import { defineCloudflareConfig } from "@opennextjs/cloudflare";

// Keep the initial runtime configuration independent of R2.
// R2-backed incremental caching is added only after the account enables R2.
export default defineCloudflareConfig({});
