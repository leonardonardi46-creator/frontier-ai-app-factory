import { transform } from "sucrase";

const forbiddenImport = /^\s*import\b|\bimport\s*\(|\bexport\s+(?:\{|\*)[\s\S]*?\s+from\s+["']/m;

export function normalizePreviewSource(code: string) {
  return code
    .normalize("NFKC")
    .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
    .replace(/\p{Cf}/gu, "")
    .replace(/\p{Zs}/gu, " ")
    .replace(/[\u2028\u2029]/g, "\n")
    .replace(/\r\n?/g, "\n")
    .trim();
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
