import { NextResponse } from "next/server";
import { getCurrentUser, hasRole, isSameOrigin } from "@/lib/auth";
import { loadAttachments } from "@/lib/ai/attachments";
import { AIProviderError, createAIProvider, isOllamaAvailable } from "@/lib/ai/provider";
import { getDb } from "@/lib/db";
import { saveCodeWithCheckpoint } from "@/lib/db-operations";
import { apiError, forbidden, readJson, unauthorized } from "@/lib/http";
import { normalizePreviewSource, validatePreviewSource, PreviewCompileError } from "@/lib/preview";
import { generateSchema } from "@/lib/schemas";
import { PROJECT_STARTER_CODE } from "@/lib/project-template";
import { enforceRateLimit } from "@/lib/rate-limit";

type RouteContext = { params: Promise<{ projectId: string }> };

function previewSourceDiagnostics(source: string) {
  const exportIndex = source.toLowerCase().indexOf("export");
  const start = exportIndex >= 0 ? Math.max(0, exportIndex - 8) : 0;
  return {
    length: source.length,
    exportTokenFound: exportIndex >= 0,
    defaultExportPatternFound: /\bexport\s+default\b/.test(source),
    sampleCodePoints: Array.from(source.slice(start, start + 64)).map((character) =>
      "U+" + (character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0"),
    ),
  };
}

export async function POST(request: Request, { params }: RouteContext) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  try {
    const { projectId } = await params;
    const input = generateSchema.parse(await readJson(request));
    const project = await getDb().project.findFirst({
      where: { id: projectId, ...(hasRole(user.role, "ADMIN") ? {} : { userId: user.id }) },
      include: { requirements: { select: { title: true, details: true } } },
    });
    if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
    const limited = await enforceRateLimit(request, "ai-generate", 10, 10 * 60, user.id);
    if (limited) return limited;

    const providerName = input.provider ?? process.env.AI_PROVIDER ?? "nvidia";
    if (providerName !== "openai" && providerName !== "anthropic" && providerName !== "ollama" && providerName !== "nvidia") {
      return NextResponse.json({ error: "Unsupported AI provider" }, { status: 400 });
    }
    if (providerName === "ollama" && !(await isOllamaAvailable())) {
      return NextResponse.json(
        { error: "Ollama is not reachable; start the local Ollama server and try again" },
        { status: 503 },
      );
    }
    const keyName = providerName === "openai"
      ? "OPENAI_API_KEY"
      : providerName === "anthropic"
        ? "ANTHROPIC_API_KEY"
        : "NVIDIA_API_KEY";
    const key = process.env[keyName];
    if (providerName !== "ollama" && !key) {
      return NextResponse.json(
        { error: `${keyName} is not configured` },
        { status: 503 },
      );
    }

    const userSettings = await getDb().user.findUnique({ where: { id: user.id }, select: { aiPreferences: true } });
    const savedModels = (userSettings?.aiPreferences as { models?: { build?: string; vision?: string } } | null)?.models;
    const attachmentReferences = [...input.history.flatMap((message) => message.attachments ?? []), ...input.attachments];
    const attachments = await loadAttachments(projectId, [...new Map(attachmentReferences.map((item) => [item.pathname, item])).values()].slice(-10));
    if (attachments.images.length && providerName !== "nvidia") {
      return NextResponse.json(
        { error: "Image attachments in the app builder require the NVIDIA provider" },
        { status: 400 },
      );
    }
    const generationInput = {
      instruction: input.instruction,
      currentCode: input.currentCode?.trim() === PROJECT_STARTER_CODE.trim() && project.currentCode.trim() === PROJECT_STARTER_CODE.trim()
        ? ""
        : input.currentCode ?? project.currentCode,
      requirements: project.requirements,
      history: input.history.map(({ role, content }) => ({ role, content })),
      attachmentContext: attachments.context,
      images: attachments.images,
      model: input.model || savedModels?.build || undefined,
      visionModel: input.visionModel || savedModels?.vision || undefined,
    };
    const provider = createAIProvider(providerName);
    let code = normalizePreviewSource(await provider.generate(generationInput));
    if (code.length > 500_000) {
      return NextResponse.json({ error: "Generated source exceeds the 500 KB project limit" }, { status: 502 });
    }

    let validationError: PreviewCompileError | null = null;
    const maxRepairAttempts = 2;
    for (let attempt = 0; attempt <= maxRepairAttempts; attempt += 1) {
      try {
        validatePreviewSource(code);
        validationError = null;
        break;
      } catch (error) {
        if (!(error instanceof PreviewCompileError)) throw error;
        console.warn("[frontier-ai-generation] preview validation diagnostic", {
          projectId,
          attempt,
          diagnostic: error.message.slice(0, 300),
          source: previewSourceDiagnostics(code),
        });
        validationError = error;
        if (attempt === maxRepairAttempts) break;

        code = normalizePreviewSource(await provider.generate({
          ...generationInput,
          ...(providerName === "nvidia"
            ? { model: "nvidia/nemotron-3.5-lightning-30b-a3b" }
            : {}),
          instruction: [
            "The previous answer was rejected by the TSX compiler. Repair it now; do not repeat the rejected syntax.",
            "Return ONLY one complete, valid TSX source file. No Markdown fences, explanations, imports, require(), dynamic imports, external packages, named exports, IIFEs, or self-invoking wrappers.",
            "The first non-whitespace characters MUST be exactly: export default function App() {",
            "The file MUST contain exactly one default-exported React component and no code outside that component except the final export syntax. Use React.useState/React.useEffect if needed; React and ReactDOM are already available globally.",
            "Use standard HTML elements and inline styles only. Keep the requested features but simplify implementation when needed. Close every JSX tag, brace, and parenthesis.",
            "Before returning, mentally check the entire TSX file for balanced JSX tags, quotes, braces, parentheses, and valid TypeScript syntax.",
            `Original user request:\n${input.instruction}`,
            `Compiler diagnostic:\n${error.message}`,
            `Previous rejected source:\n${code}`,
          ].join("\n\n"),
          currentCode: code,
          history: [],
        }));
        if (code.length > 500_000) {
          return NextResponse.json({ error: "Generated source exceeds the 500 KB project limit" }, { status: 502 });
        }
      }
    }

    if (validationError) {
      console.warn("[frontier-ai-generation] TSX validation failed after repair attempts", {
        projectId,
        provider: providerName,
        model: generationInput.model || (providerName === "nvidia" ? process.env.NVIDIA_MODEL || "nvidia/nemotron-3.5-lightning-30b-a3b" : "provider-default"),
        repairAttempts: maxRepairAttempts,
        diagnostic: validationError.message.slice(0, 600),
      });
      return NextResponse.json(
        {
          error: `L'AI ha generato codice non valido anche dopo ${maxRepairAttempts} tentativi di correzione. Il progetto precedente è stato conservato. Errore: ${validationError.message}`,
          stage: "compile",
          repairAttempts: maxRepairAttempts,
        },
        { status: 422 },
      );
    }
    const updatedProject = await saveCodeWithCheckpoint(project.id, `AI update (${providerName})`, code);
    return NextResponse.json({ project: updatedProject, code, provider: providerName });
  } catch (error) {
    if (error instanceof AIProviderError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return apiError(error);
  }
}
