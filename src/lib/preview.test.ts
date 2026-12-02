import { describe, expect, it } from "vitest";
import { PreviewCompileError, validatePreviewSource } from "@/lib/preview";

describe("validatePreviewSource", () => {
  it("accepts a self-contained default-exported TSX component", () => {
    expect(() => validatePreviewSource("export default function App() { return <main>OK</main>; }" )).not.toThrow();
  });

  it("rejects external imports", () => {
    expect(() => validatePreviewSource('import React from "react"; export default function App() { return <main />; }'))
      .toThrow(PreviewCompileError);
  });

  it("rejects invalid TSX syntax", () => {
    expect(() => validatePreviewSource("export default function App( { return <main />; }"))
      .toThrow(PreviewCompileError);
  });
});
