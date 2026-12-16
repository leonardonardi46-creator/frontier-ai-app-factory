import { describe, expect, it } from "vitest";
import { normalizePreviewSource, PreviewCompileError, validatePreviewSource } from "@/lib/preview";

describe("validatePreviewSource", () => {
  it("accepts a self-contained default-exported TSX component", () => {
    expect(() => validatePreviewSource("export default function App() { return <main>OK</main>; }")).not.toThrow();
  });

  it("strips a Markdown TSX fence preceded by a leading newline", () => {
    const source = "\n```tsx\nexport default function App() { return <main>OK</main>; }\n```";
    expect(normalizePreviewSource(source)).toBe("export default function App() { return <main>OK</main>; }");
    expect(() => validatePreviewSource(source)).not.toThrow();
  });

  it("strips a complete Markdown TSX fence before validation", () => {
    const source = "```tsx\nexport default function App() { return <main>OK</main>; }\n```";
    expect(normalizePreviewSource(source)).toBe("export default function App() { return <main>OK</main>; }");
    expect(() => validatePreviewSource(source)).not.toThrow();
  });

  it("normalizes invisible Unicode separators around JavaScript keywords", () => {
    const source = "export\u200B\u00A0default function App() { return <main>OK</main>; }";
    expect(normalizePreviewSource(source)).toContain("export default");
    expect(() => validatePreviewSource(source)).not.toThrow();
  });

  it("removes a leading BOM and normalizes compatibility whitespace", () => {
    const source = "\uFEFFexport\u00A0default function App() { return <main>OK</main>; }";
    expect(normalizePreviewSource(source)).toBe("export default function App() { return <main>OK</main>; }");
    expect(() => validatePreviewSource(source)).not.toThrow();
  });

  it("removes Unicode format controls and normalizes all Unicode space separators", () => {
    const source = "\u200Eexport\u2061\u202Fdefault\u2028function App() { return <main>OK</main>; }";
    expect(normalizePreviewSource(source)).toBe("export default\nfunction App() { return <main>OK</main>; }");
    expect(() => validatePreviewSource(source)).not.toThrow();
  });

  it("promotes a single named React component export to default", () => {
    const source = "export function CounterApp() { return <main>OK</main>; }";
    expect(normalizePreviewSource(source)).toContain("export default CounterApp;");
    expect(() => validatePreviewSource(source)).not.toThrow();
  });

  it("removes the global React default import", () => {
    const source = 'import React from "react";\nexport default function App() { return <main>{React.version}</main>; }';
    expect(normalizePreviewSource(source)).not.toContain("import React");
    expect(() => validatePreviewSource(source)).not.toThrow();
  });

  it("rewrites named React hook imports to the global React object", () => {
    const source = 'import { useState } from "react";\nexport default function App() { const [value] = useState(0); return <main>{value}</main>; }';
    expect(normalizePreviewSource(source)).toContain("const { useState } = React;");
    expect(() => validatePreviewSource(source)).not.toThrow();
  });
  it("rejects external imports", () => {
    expect(() => validatePreviewSource('import { something } from "some-package"; export default function App() { return <main />; }'))
      .toThrow(PreviewCompileError);
  });

  it("rejects invalid TSX syntax", () => {
    expect(() => validatePreviewSource("export default function App( { return <main />; }"))
      .toThrow(PreviewCompileError);
  });
});
