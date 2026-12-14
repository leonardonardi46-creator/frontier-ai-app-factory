import { transform } from "sucrase";

const forbiddenImport = /^\s*import\b|\bimport\s*\(|\bexport\s+(?:\{|\*)[\s\S]*?\s+from\s+["']/m;

export function normalizePreviewSource(code: string) {
  let source = code
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/\p{Cf}/gu, "")
    .replace(/\p{Zs}/gu, " ")
    .replace(/[\u2028\u2029]/g, "\n")
    .replace(/\r\n?/g, "\n")
    .trim();

  // Models sometimes wrap otherwise valid source in a Markdown TSX/JSX fence.
  // Strip only a single fence that encloses the complete response.
  const fencedSource = source.match(/^\x60\x60\x60(?:tsx?|jsx?|typescript|javascript)?[ \\t]*\\n([\\s\\S]*?)\\n\x60\x60\x60[ \\t]*$/i);
  if (fencedSource?.[1]) source = fencedSource[1].trim();

  // React is provided by the isolated preview runtime; normalize React-only imports.
  source = source.replace(
    /^\s*import\s+React\s*,\s*\{([^}]+)\}\s+from\s+["']react["'];?\s*$/gm,
    (_match, imports: string) => "const { " + imports.trim() + " } = React;",
  );
  source = source.replace(/^\s*import\s+(?:React|\*\s+as\s+React)\s+from\s+["']react["'];?\s*$/gm, "");
  source = source.replace(
    /^\s*import\s+\{([^}]+)\}\s+from\s+["']react["'];?\s*$/gm,
    (_match, imports: string) => "const { " + imports.trim() + " } = React;",
  );

  // Promote a single named component export to the default export expected by the renderer.
  if (!/\bexport\s+default\b/.test(source)) {
    const namedComponent = source.match(/^export\s+(?:function|class)\s+([A-Za-z_$][\w$]*)\b/m)
      ?? source.match(/^export\s+(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=/m);
    if (namedComponent?.[1]) {
      source = source.replace(/^export\s+(?=(?:function|class|const|let|var)\s+)/m, "");
      source += "\n\nexport default " + namedComponent[1] + ";";
    }
  }

  return source;
}
export function validatePreviewSource(code: string) {
  const source = normalizePreviewSource(code);
  if (!source) throw new PreviewCompileError("Preview source is empty.");
  if (source.length > 500_000) throw new PreviewCompileError("Preview source exceeds the 500 KB limit.");
  if (!/\bexport\s+default\b/.test(source)) {
    throw new PreviewCompileError("Preview source must contain a default-exported React component.");
  }
  if (forbiddenImport.test(source)) {
    throw new PreviewCompileError("Generated previews must be self-contained and cannot import packages.");
  }
  try {
    transform(source, { transforms: ["typescript", "jsx"] });
  } catch (error) {
    throw new PreviewCompileError(error instanceof Error ? error.message : "Invalid TSX source.");
  }
}

export class PreviewCompileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PreviewCompileError";
  }
}
