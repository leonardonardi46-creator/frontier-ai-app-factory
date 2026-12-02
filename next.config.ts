import type { NextConfig } from "next";
import { initOpenNextCloudflareForDev } from "@opennextjs/cloudflare";

initOpenNextCloudflareForDev();

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  serverExternalPackages: ["esbuild", "@prisma/client", ".prisma/client", "pg"],
  outputFileTracingIncludes: {
    "/api/projects/*/preview": ["./node_modules/react/**/*", "./node_modules/react-dom/**/*"],
    "/api/projects/*/ai": ["./node_modules/react/**/*", "./node_modules/react-dom/**/*"],
  },
};

export default nextConfig;
