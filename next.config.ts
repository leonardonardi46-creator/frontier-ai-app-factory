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
};

export default nextConfig;
