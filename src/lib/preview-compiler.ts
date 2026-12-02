import * as esbuild from "esbuild-wasm/esm/browser.js";

const forbiddenImport = /^\s*import\b|\bimport\s*\(|\bexport\s+(?:\{|\*)[\s\S]*?\s+from\s*["']?/m;

export async function bundlePreviewSource(source: string): Promise<string> {
  if (forbiddenImport.test(source)) {
    throw new Error("Imports are not allowed in isolated previews.");
  }
  const result = await esbuild.build({
    stdin: {
      contents: `import App from "virtual:frontier-app";\nconst root = ReactDOM.createRoot(document.getElementById("root"));\nroot.render(React.createElement(App));`,
      resolveDir: "/",
      sourcefile: "frontier-preview-entry.jsx",
      loader: "jsx",
    },
    bundle: true,
    write: false,
    logLevel: "silent",
    format: "iife",
    platform: "browser",
    target: "es2020",
    jsx: "transform",
    jsxFactory: "React.createElement",
    jsxFragment: "React.Fragment",
    plugins: [{
      name: "frontier-preview-source",
      setup(build) {
        build.onResolve({ filter: /^virtual:frontier-app$/ }, () => ({
          path: "app.tsx",
          namespace: "frontier-preview",
        }));
        build.onLoad({ filter: /.*/, namespace: "frontier-preview" }, () => ({
          contents: source,
          loader: "tsx",
        }));
        build.onResolve({ filter: /.*/, namespace: "frontier-preview" }, (args) => ({
          errors: [{ text: `Imports are not allowed in isolated previews: ${args.path}` }],
        }));
      },
    }],
  });
  return result.outputFiles[0].text;
}
