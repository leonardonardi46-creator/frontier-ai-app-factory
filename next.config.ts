import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  serverExternalPackages: ["esbuild"],
  outputFileTracingIncludes: {
    "/api/projects/*/preview": ["./node_modules/react/**/*", "./node_modules/react-dom/**/*"],
    "/api/projects/*/ai": ["./node_modules/react/**/*", "./node_modules/react-dom/**/*"],
  },
};

export default nextConfig;
