import { NextResponse } from "next/server";
import { getCurrentUser, isSameOrigin } from "@/lib/auth";
import { readJson, forbidden, unauthorized } from "@/lib/http";
import { getDb } from "@/lib/db";
import { z } from "zod";
import { enforceRateLimit } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";
const inputSchema = z.object({
  model: z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9._/-]+$/).optional(),
});

function safeDetail(value: string) {
  return value
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/nvapi-[A-Za-z0-9_-]+/gi, "[redacted]")
    .replace(/(api[_-]?key|token|secret)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]")
    .slice(0, 900);
}

function providerDetail(raw: string) {
  if (!raw) return "";
  try {
    const parsed = JSON.parse(raw) as { detail?: unknown; message?: unknown; title?: unknown; error?: unknown };
    const candidate = [parsed.detail, parsed.message, parsed.title, parsed.error]
      .find((item) => typeof item === "string" && item.trim());
    return safeDetail(typeof candidate === "string" ? candidate : raw);
  } catch {
    return safeDetail(raw);
  }
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const limited = await enforceRateLimit(request, "ai-test", 5, 10 * 60, user.id);
  if (limited) return limited;

  const key = process.env.NVIDIA_API_KEY;
  if (!key) {
    return NextResponse.json({ error: "NVIDIA_API_KEY non è configurata sul server.", stage: "configuration" }, { status: 503 });
  }

  try {
    const input = inputSchema.parse(await readJson(request));
    const saved = await getDb().user.findUnique({
      where: { id: user.id },
      select: { aiPreferences: true },
    });
    const preferred = (saved?.aiPreferences as { models?: { chat?: string } } | null)?.models?.chat;
    const configured = input.model || preferred || process.env.NVIDIA_CHAT_MODEL || process.env.NVIDIA_MODEL;

    const catalogueResponse = await fetch("https://integrate.api.nvidia.com/v1/models", {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
    const catalogueRaw = await catalogueResponse.text().catch(() => "");
    let catalogue: string[] = [];
    if (catalogueResponse.ok) {
      try {
        const payload = JSON.parse(catalogueRaw) as { data?: Array<{ id?: unknown }> };
        catalogue = Array.isArray(payload.data)
          ? payload.data.flatMap((item) =>
              typeof item.id === "string" && /^[A-Za-z0-9._/-]{1,200}$/.test(item.id) ? [item.id] : [],
            )
          : [];
      } catch {
        return NextResponse.json({
          ok: false,
          stage: "catalogue",
          status: catalogueResponse.status,
          error: "NVIDIA ha restituito un catalogo in formato non valido.",
          detail: providerDetail(catalogueRaw),
        }, { status: 502 });
      }
    } else {
      const detail = providerDetail(catalogueRaw);
      return NextResponse.json({
        ok: false,
        stage: "catalogue",
        status: catalogueResponse.status,
        error: `La richiesta al catalogo NVIDIA è fallita (HTTP ${catalogueResponse.status}).`,
        ...(detail ? { detail } : {}),
      }, { status: 502 });
    }

    const model = configured || (catalogue.includes("nvidia/nemotron-3.5-lightning-30b-a3b")
      ? "nvidia/nemotron-3.5-lightning-30b-a3b"
      : catalogue[0]);

    if (!model) {
      return NextResponse.json({
        ok: false,
        stage: "model",
        status: 422,
        error: "NVIDIA non ha restituito modelli disponibili e non è configurato un modello predefinito.",
      }, { status: 422 });
    }

    if (catalogue.length && !catalogue.includes(model)) {
      return NextResponse.json({
        ok: false,
        stage: "model",
        status: 422,
        model,
        error: `Il modello selezionato non compare nel catalogo NVIDIA attuale: ${model}`,
      }, { status: 422 });
    }

    const response = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${key}`,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply with exactly: OK" }],
        max_tokens: 128,
        temperature: 0,
        stream: false,
        chat_template_kwargs: { enable_thinking: false },
      }),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });

    if (!response.ok) {
      const detail = providerDetail(await response.text().catch(() => ""));
      return NextResponse.json({
        ok: false,
        stage: "inference",
        status: response.status,
        model,
        error: `La richiesta di inferenza NVIDIA è fallita (HTTP ${response.status}).`,
        ...(detail ? { detail } : {}),
      }, { status: 502 });
    }

    const result: unknown = await response.json();
    const choice = (result as { choices?: Array<{ message?: { content?: string; reasoning_content?: string; reasoning?: string }; finish_reason?: string }> }).choices?.[0];
    const message = choice?.message?.content;
    if (typeof message !== "string" || !message.trim()) {
      return NextResponse.json({
        ok: false,
        stage: "response",
        status: 502,
        model,
        error: "NVIDIA ha restituito una risposta senza testo finale.",
        ...(choice?.finish_reason ? { finishReason: choice.finish_reason } : {}),
        ...(choice?.message?.reasoning_content || choice?.message?.reasoning ? { reasoningReturned: true } : {}),
      }, { status: 502 });
    }

    return NextResponse.json({ ok: true, message: "Connessione NVIDIA verificata", model });
  } catch (error) {
    return NextResponse.json({
      ok: false,
      stage: "request",
      error: error instanceof Error ? error.message : "Test NVIDIA non riuscito",
    }, { status: 502 });
  }
}
