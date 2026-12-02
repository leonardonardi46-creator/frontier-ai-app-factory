import { NextResponse } from "next/server";
import { getCurrentUser, isSameOrigin } from "@/lib/auth";
import { AIProviderError, NvidiaProvider, type NvidiaMessage } from "@/lib/ai/provider";
import { getDb } from "@/lib/db";
import { apiError, forbidden, readJson, unauthorized } from "@/lib/http";
import { aiChatSchema } from "@/lib/schemas";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  try {
    const input = aiChatSchema.parse(await readJson(request));
    if (input.messages.at(-1)?.role !== "user") return NextResponse.json({ error: "L'ultimo messaggio deve essere dell'utente." }, { status: 400 });
    if (!process.env.NVIDIA_API_KEY) return NextResponse.json({ error: "NVIDIA_API_KEY non è configurata sul server." }, { status: 503 });
    const settings = await getDb().user.findUnique({ where: { id: user.id }, select: { aiPreferences: true } });
    const models = (settings?.aiPreferences as { models?: { chat?: string; vision?: string } } | null)?.models;
    const messages: NvidiaMessage[] = [
      { role: "system", content: "Sei FRONTIER Copilot, un assistente AI generale e competente. Rispondi nella lingua dell'utente, con chiarezza e precisione. Aiuta a progettare prodotti, scrivere codice, analizzare problemi e pianificare attività. Non dichiarare di aver eseguito azioni che non hai realmente eseguito." },
      ...input.messages,
    ];
    const message = await new NvidiaProvider().chat(messages, input.model || models?.chat, input.visionModel || models?.vision);
    return NextResponse.json({ message });
  } catch (error) {
    if (error instanceof AIProviderError) return NextResponse.json({ error: error.message }, { status: error.status });
    return apiError(error);
  }
}
