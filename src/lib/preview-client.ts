import * as esbuild from "esbuild-wasm/esm/browser.js";
import { bundlePreviewSource } from "@/lib/preview-compiler";

let initialization: Promise<void> | undefined;
let runtimeSource: Promise<string> | undefined;

async function initializeCompiler() {
  if (!initialization) {
    initialization = esbuild.initialize({
      wasmURL: new URL("/esbuild.wasm", window.location.origin),
      // Running in the main thread avoids blob-worker/CSP incompatibilities in iOS Safari and embedded previews.
      worker: false,
    }).catch((error) => {
      initialization = undefined;
      throw error;
    });
  }
  await initialization;
}

async function loadPreviewRuntime() {
  if (!runtimeSource) {
    runtimeSource = fetch("/frontier-preview-runtime.js", { cache: "force-cache" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Preview runtime asset is unavailable.");
        return response.text();
      })
      .catch((error) => {
        runtimeSource = undefined;
        throw error;
      });
  }
  return runtimeSource;
}

export async function compilePreviewInBrowser(source: string) {
  await initializeCompiler();
  const [javascript, runtime] = await Promise.all([
    bundlePreviewSource(source),
    loadPreviewRuntime(),
  ]);
  return `${runtime}\n${javascript}`;
}
