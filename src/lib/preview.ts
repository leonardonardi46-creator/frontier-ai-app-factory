import { transform } from "sucrase";

const forbiddenImport = /^\s*import\b|\bimport\s*\(|\bexport\s+(?:\{|\*)[\s\S]*?\s+from\s*["\x27]/m;

export function validatePreviewSource(code: string) {
  if (!code.trim()) throw new PreviewCompileError("Preview source is empty.");
  if (code.length > 500_000) throw new PreviewCompileError("Preview source exceeds the 500 KB limit.");
  if (!/\bexport\s+default\b/.test(code)) {
    throw new PreviewCompileError("Preview source must contain a default-exported React component.");
  }
  if (forbiddenImport.test(code)) {
    throw new PreviewCompileError("Generated previews must be self-contained and cannot import packages.");
  }
  try {
    transform(code, { transforms: ["typescript", "jsx"] });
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
