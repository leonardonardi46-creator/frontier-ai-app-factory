import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser, hasRole, isSameOrigin } from "@/lib/auth";
import { AIProviderError, NvidiaProvider } from "@/lib/ai/provider";
import { getDb } from "@/lib/db";
import { saveCodeWithCheckpoint } from "@/lib/db-operations";
import { apiError, forbidden, readJson, unauthorized } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";
import { normalizePreviewSource, PreviewCompileError, validatePreviewSource } from "@/lib/preview";

type RouteContext = { params: Promise<{ projectId: string }> };
const repairSchema = z.object({
  code: z.string().min(1).max(500_000),
  diagnostic: z.string().trim().min(1).max(4000),
});

export async function POST(request: Request, { params }: RouteContext) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  try {
    const { projectId } = await params;
    const input = repairSchema.parse(await readJson(request));
    const project = await getDb().project.findFirst({
      where: { id: projectId, ...(hasRole(user.role, "ADMIN") ? {} : { userId: user.id }) },
      select: { id: true },
    });
    if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });

    const limited = await enforceRateLimit(request, "preview-repair", 5, 10 * 60, user.id);
    if (limited) return limited;
    if (!process.env.NVIDIA_API_KEY) {
      return NextResponse.json({ error: "NVIDIA_API_KEY is not configured" }, { status: 503 });
    }

    const provider = new NvidiaProvider();
    let repaired = normalizePreviewSource(await provider.generate({
      instruction: [
        "Repair the existing React application so it compiles and runs in FRONTIER's isolated browser preview.",
        "Return ONLY one complete TSX file with exactly one default-exported React component. No Markdown, explanation, imports, require, dynamic imports, or external packages.",
        "React, ReactDOM, and common React hooks are available globally. Use React.useState, React.useEffect, React.useMemo, and React.useCallback rather than bare hook names.",
        "Preserve the app's purpose, visual design, existing features, and working interactions. Make the smallest necessary corrections.",
        "Use standard JSX, HTML elements, inline styles, and browser APIs supported by modern mobile and desktop browsers.",
        "Compiler/runtime diagnostic:",
        input.diagnostic,
      ].join("\n"),
      currentCode: input.code,
      requirements: [],
      history: [],
      model: "nvidia/nemotron-3.5-lightning-30b-a3b",
    }));

    let validationError: PreviewCompileError | null = null;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        validatePreviewSource(repaired);
        validationError = null;
        break;
      } catch (error) {
        if (!(error instanceof PreviewCompileError)) throw error;
        validationError = error;
        if (attempt === 1) break;
        repaired = normalizePreviewSource(await provider.generate({
          instruction: [
            "The previous repair still failed TSX validation. Fix the exact syntax problem and return only the full corrected TSX source.",
            "No imports, no Markdown, one default-exported React component. Use React.useState for hooks.",
            `Compiler diagnostic: ${error.message}`,
          ].join("\n"),
          currentCode: repaired,
          requirements: [],
          history: [],
          model: "nvidia/nemotron-3.5-lightning-30b-a3b",
        }));
      }
    }

    if (validationError) {
      return NextResponse.json({
        error: `L'AI non è riuscita a correggere il codice: ${validationError.message}`,
        stage: "repair",
      }, { status: 422 });
    }

    const updatedProject = await saveCodeWithCheckpoint(project.id, "AI preview repair", repaired);
    return NextResponse.json({ code: repaired, project: updatedProject });
  } catch (error) {
    if (error instanceof AIProviderError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return apiError(error);
  }
}
