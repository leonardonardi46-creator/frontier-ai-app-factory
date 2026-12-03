import { NextResponse } from "next/server";
import { getCurrentUser, hasRole, isSameOrigin } from "@/lib/auth";
import { loadAttachments } from "@/lib/ai/attachments";
import { AIProviderError, createAIProvider, isOllamaAvailable } from "@/lib/ai/provider";
import { getDb } from "@/lib/db";
import { saveCodeWithCheckpoint } from "@/lib/db-operations";
import { apiError, forbidden, readJson, unauthorized } from "@/lib/http";
import { validatePreviewSource, PreviewCompileError } from "@/lib/preview";
import { generateSchema } from "@/lib/schemas";
import { PROJECT_STARTER_CODE } from "@/lib/project-template";
import { enforceRateLimit } from "@/lib/rate-limit";

type RouteContext = { params: Promise<{ projectId: string }> };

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
    const attachments = await loadAttachments(projectId, input.attachments);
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
      history: input.history,
      attachmentContext: attachments.context,
      images: attachments.images,
      model: input.model || savedModels?.build || undefined,
      visionModel: input.visionModel || savedModels?.vision || undefined,
    };
    const provider = createAIProvider(providerName);
    let code = await provider.generate(generationInput);
    if (code.length > 500_000) {
      return NextResponse.json({ error: "Generated source exceeds the 500 KB project limit" }, { status: 502 });
    }
    try {
      validatePreviewSource(code);
    } catch (error) {
      if (!(error instanceof PreviewCompileError)) throw error;
      code = await provider.generate({
        ...generationInput,
        instruction: [
          "Repair the complete React component below so it compiles as self-contained TSX.",
          "Preserve the user's requested features. Do not add package imports.",
          `Original request: ${input.instruction}`,
          `Compiler errors:\n${error.message}`,
        ].join("\n\n"),
        currentCode: code,
      });
      if (code.length > 500_000) {
        return NextResponse.json({ error: "Generated source exceeds the 500 KB project limit" }, { status: 502 });
      }
      try {
        validatePreviewSource(code);
      } catch (repairError) {
        if (repairError instanceof PreviewCompileError) {
          return NextResponse.json(
            { error: `The generated app still has compile errors: ${repairError.message}` },
            { status: 422 },
          );
        }
        throw repairError;
      }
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
