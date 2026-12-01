import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser, isSameOrigin } from "@/lib/auth";
import { db } from "@/lib/db";
import { forbidden, readJson, unauthorized } from "@/lib/http";

const modelId = z.string().trim().max(200).regex(/^[A-Za-z0-9._/-]*$/);
const preferencesSchema = z.object({
  models: z.object({
    build: modelId,
    chat: modelId,
    vision: modelId,
    image: modelId,
  }),
  pinnedModels: z.array(modelId.min(1)).max(100),
}).strict();

const defaults = {
  models: { build: "", chat: "", vision: "", image: "" },
  pinnedModels: [] as string[],
};

function normalize(value: unknown) {
  const parsed = preferencesSchema.safeParse(value);
  return parsed.success ? parsed.data : defaults;
}

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const record = await db.user.findUnique({ where: { id: user.id }, select: { aiPreferences: true } });
  return NextResponse.json({ preferences: normalize(record?.aiPreferences) });
}

export async function PUT(request: Request) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  try {
    const preferences = preferencesSchema.parse(await readJson(request));
    const uniquePinned = [...new Set(preferences.pinnedModels)];
    const saved = { ...preferences, pinnedModels: uniquePinned };
    await db.user.update({ where: { id: user.id }, data: { aiPreferences: saved } });
    return NextResponse.json({ preferences: saved });
  } catch {
    return NextResponse.json({ error: "Preferenze AI non valide" }, { status: 400 });
  }
}
