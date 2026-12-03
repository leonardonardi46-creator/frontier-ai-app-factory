import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

if (process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE) {
  initOpenNextCloudflareForDev();
}

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  serverExternalPackages: ["@prisma/client", ".prisma/client", "pg"],
  outputFileTracingIncludes: {
    "/api/projects/*/preview": ["./node_modules/react/**/*", "./node_modules/react-dom/**/*"],
    "/api/projects/*/ai": ["./node_modules/react/**/*", "./node_modules/react-dom/**/*"],
  },
  // These packages are build-time or browser-side only. Excluding them from
  // server file tracing keeps their WASM engines out of the Cloudflare Worker.
  // esbuild-wasm is copied to /public by the prebuild script and served as an asset.
  outputFileTracingExcludes: {
    "/*": [
      "./node_modules/esbuild-wasm/**/*",
      "./node_modules/prisma/**/*",
      "./node_modules/@prisma/dev/**/*",
      "./node_modules/@prisma/engines/**/*",
    ],
  },
};

export default nextConfig;
