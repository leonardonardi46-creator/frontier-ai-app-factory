import { NextResponse } from "next/server";
import { getCurrentUser, isSameOrigin } from "@/lib/auth";
import { readJson, forbidden, unauthorized } from "@/lib/http";
import { db } from "@/lib/db";
import { z } from "zod";

export const dynamic = "force-dynamic";
const inputSchema = z.object({ model: z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9._/-]+$/).optional() });

function safeDetail(value: string) {
  return value.replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/nvapi-[A-Za-z0-9_-]+/gi, "[redacted]")
    .replace(/(api[_-]?key|token|secret)\s*[:=]\s*[^\s,;]+/gi, "$1=[redacted]").slice(0, 900);
}

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const key = process.env.NVIDIA_API_KEY;
  if (!key) return NextResponse.json({ error: "NVIDIA_API_KEY non è configurata sul server." }, { status: 503 });
  try {
    const input = inputSchema.parse(await readJson(request));
    const saved = await db.user.findUnique({ where: { id: user.id }, select: { aiPreferences: true } });
    const preferred = (saved?.aiPreferences as { models?: { chat?: string } } | null)?.models?.chat;
    const configured = input.model || preferred || process.env.NVIDIA_CHAT_MODEL || process.env.NVIDIA_MODEL;
    const catalogueResponse = await fetch("https://integrate.api.nvidia.com/v1/models", {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      signal: AbortSignal.timeout(12_000), cache: "no-store",
    });
    let catalogue: string[] = [];
    if (catalogueResponse.ok) {
      const payload: unknown = await catalogueResponse.json();
      const records = (payload as { data?: Array<{ id?: unknown }> }).data;
      catalogue = Array.isArray(records) ? records.flatMap((item) =>
        typeof item.id === "string" && /^[A-Za-z0-9._/-]{1,200}$/.test(item.id) ? [item.id] : []) : [];
    }
    const model = configured || (catalogue.includes("nvidia/nemotron-3.5-lightning-30b-a3b")
      ? "nvidia/nemotron-3.5-lightning-30b-a3b" : catalogue[0]);
    if (!model) {
      const body = safeDetail(await catalogueResponse.text().catch(() => ""));
      return NextResponse.json({
        ok: false,
        error: catalogueResponse.status === 410
          ? "NVIDIA restituisce HTTP 410 anche sul catalogo modelli: problema lato servizio/account NVIDIA."
          : `Catalogo NVIDIA non disponibile (HTTP ${catalogueResponse.status}). ${body}`,
        status: catalogueResponse.status, stage: "catalogue",
      }, { status: 502 });
    }
    if (catalogue.length && !catalogue.includes(model)) {
      return NextResponse.json({
        ok: false,
        error: `Il modello "${model}" non è nel catalogo NVIDIA attuale. Seleziona un modello disponibile.`,
        status: 422, stage: "model", model,
      }, { status: 422 });
    }
    const response = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ model, messages: [{ role: "user", content: "Reply with exactly: OK" }], max_tokens: 8, temperature: 0, stream: false }),
      signal: AbortSignal.timeout(20_000), cache: "no-store",
    });
    if (!response.ok) {
      const raw = await response.text().catch(() => "");
      let detail = raw;
      try {
        const parsed = JSON.parse(raw) as { detail?: string; message?: string; title?: string };
        detail = parsed.detail || parsed.message || parsed.title || raw;
      } catch { /* use provider text */ }
      const safe = safeDetail(detail || response.statusText);
      const accountBlocked = response.status === 410 && !/end.of.life|deprecated|retired|model.*gone/i.test(safe);
      const error = accountBlocked
        ? "NVIDIA restituisce HTTP 410 sull'inferenza mentre il catalogo è raggiungibile. È probabile che l'accesso agli endpoint pubblici di inferenza non sia abilitato per l'organizzazione NVIDIA. Serve verifica/abilitazione da NVIDIA Build Support; il codice non può aggirare questa autorizzazione."
        : response.status === 410 ? `NVIDIA ha ritirato o disattivato il modello ${model}: ${safe}`
        : `NVIDIA ha rifiutato la richiesta (HTTP ${response.status}): ${safe}`;
      return NextResponse.json({ ok: false, error, status: response.status, stage: "inference", model, detail: safe }, { status: 502 });
    }
    const result: unknown = await response.json();
    const message = (result as { choices?: Array<{ message?: { content?: string } }> }).choices?.[0]?.message?.content;
    if (typeof message !== "string" || !message.trim()) return NextResponse.json({ error: "NVIDIA ha risposto senza contenuto.", status: 502, stage: "response", model }, { status: 502 });
    return NextResponse.json({ ok: true, message: "Connessione NVIDIA verificata", model });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "Test NVIDIA non riuscito" }, { status: 400 });
  }
}
