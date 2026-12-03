import { beforeAll, describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import * as esbuild from "esbuild-wasm/esm/browser.js";
import { bundlePreviewSource } from "@/lib/preview-compiler";

beforeAll(async () => {
  Object.defineProperty(globalThis, "self", { value: globalThis, configurable: true });
  const wasmBytes = await readFile(resolve(process.cwd(), "node_modules/esbuild-wasm/esbuild.wasm"));
  const wasmModule = await WebAssembly.compile(wasmBytes);
  await esbuild.initialize({ wasmModule, worker: false });
});

describe("bundlePreviewSource", () => {
  it("compiles self-contained TSX into a runnable preview bundle", async () => {
    const output = await bundlePreviewSource("export default function App() { return <main>Preview works</main>; }");
    expect(output).toContain("ReactDOM.createRoot");
    expect(output).toContain("React.createElement");
    expect(output).toContain("Preview works");
  });

  it("rejects package imports in the isolated preview", async () => {
    await expect(bundlePreviewSource('import x from "not-allowed"; export default function App() { return <main />; }'))
      .rejects.toThrow("Imports are not allowed");
  });
});
