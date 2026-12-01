import { NextResponse } from "next/server";
import { getCurrentUser, isSameOrigin } from "@/lib/auth";
import { readJson, forbidden, unauthorized } from "@/lib/http";
import { z } from "zod";

const inputSchema = z.object({
  model: z.string().trim().min(1).max(200).regex(/^[A-Za-z0-9._/-]+$/).optional(),
});

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const key = process.env.NVIDIA_API_KEY;
  if (!key) return NextResponse.json({ error: "NVIDIA_API_KEY is not configured on the server" }, { status: 503 });

  try {
    const input = inputSchema.parse(await readJson(request));
    const response = await fetch("https://integrate.api.nvidia.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: input.model || process.env.NVIDIA_CHAT_MODEL || process.env.NVIDIA_MODEL || "google/gemma-4-31b-it",
        messages: [{ role: "user", content: "Reply with exactly: OK" }],
        max_tokens: 8,
        temperature: 0,
      }),
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    if (!response.ok) return NextResponse.json({ error: `NVIDIA connection test failed (${response.status})` }, { status: 502 });
    const result: unknown = await response.json();
    const message = (result as { choices?: Array<{ message?: { content?: string } }> }).choices?.[0]?.message?.content;
    if (typeof message !== "string" || !message.trim()) return NextResponse.json({ error: "NVIDIA returned no test response" }, { status: 502 });
    return NextResponse.json({ ok: true, message: "Connessione NVIDIA verificata" });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : "NVIDIA connection test failed" }, { status: 400 });
  }
}