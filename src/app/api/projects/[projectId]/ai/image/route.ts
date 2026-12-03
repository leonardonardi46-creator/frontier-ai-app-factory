import { NextResponse } from "next/server";
import { getCurrentUser, hasRole, isSameOrigin } from "@/lib/auth";
import { AIProviderError, NvidiaProvider } from "@/lib/ai/provider";
import { getDb } from "@/lib/db";
import { apiError, forbidden, readJson, unauthorized } from "@/lib/http";
import { imageGenerationSchema } from "@/lib/schemas";
import { enforceRateLimit } from "@/lib/rate-limit";

type RouteContext = { params: Promise<{ projectId: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  try {
    const { projectId } = await params;
    const input = imageGenerationSchema.parse(await readJson(request));
    const project = await getDb().project.findFirst({
      where: { id: projectId, ...(hasRole(user.role, "ADMIN") ? {} : { userId: user.id }) },
      select: { id: true },
    });
    if (!project) return NextResponse.json({ error: "Project not found" }, { status: 404 });
    const limited = await enforceRateLimit(request, "ai-image", 5, 60 * 60, user.id);
    if (limited) return limited;
    if (!process.env.NVIDIA_API_KEY) {
      return NextResponse.json({ error: "NVIDIA_API_KEY is not configured" }, { status: 503 });
    }
    const userSettings = await getDb().user.findUnique({ where: { id: user.id }, select: { aiPreferences: true } });
    const savedModels = (userSettings?.aiPreferences as { models?: { image?: string } } | null)?.models;
    const image = await new NvidiaProvider().generateImage(input.prompt, input.model || savedModels?.image);
    return NextResponse.json({ image });
  } catch (error) {
    if (error instanceof AIProviderError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    return apiError(error);
  }
}
