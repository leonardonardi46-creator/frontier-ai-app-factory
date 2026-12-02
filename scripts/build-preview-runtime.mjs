import { copyFile, mkdir } from "node:fs/promises";
import { build } from "esbuild";

await mkdir("public", { recursive: true });
await copyFile("node_modules/esbuild-wasm/esbuild.wasm", "public/esbuild.wasm");
await build({
  entryPoints: ["src/lib/preview-runtime-entry.ts"],
  bundle: true,
  outfile: "public/frontier-preview-runtime.js",
  format: "iife",
  platform: "browser",
  target: ["es2020"],
  minify: true,
  legalComments: "none",
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
});
