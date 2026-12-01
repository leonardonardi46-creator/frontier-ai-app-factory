import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const key = process.env.NVIDIA_API_KEY;
  if (!key) {
    return NextResponse.json({
      provider: "nvidia",
      configured: false,
      models: [],
      error: "NVIDIA_API_KEY is not configured on the server",
    }, { status: 503 });
  }

  try {
    const response = await fetch("https://integrate.api.nvidia.com/v1/models", {
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      signal: AbortSignal.timeout(15_000),
      cache: "no-store",
    });
    if (!response.ok) {
      return NextResponse.json({
        provider: "nvidia",
        configured: true,
        models: [],
        error: `NVIDIA model catalogue request failed (${response.status})`,
      }, { status: response.status === 401 ? 502 : 503 });
    }
    const payload: unknown = await response.json();
    const records = (payload as { data?: Array<{ id?: unknown; owned_by?: unknown; object?: unknown }> }).data;
    const models = Array.isArray(records)
      ? records.flatMap((item) => typeof item.id === "string" && /^[A-Za-z0-9._/-]{1,200}$/.test(item.id)
        ? [{ id: item.id, ...(typeof item.owned_by === "string" ? { ownedBy: item.owned_by } : {}) }]
        : [])
      : [];
    return NextResponse.json({ provider: "nvidia", configured: true, models });
  } catch {
    return NextResponse.json({
      provider: "nvidia",
      configured: true,
      models: [],
      error: "Unable to reach the NVIDIA model catalogue",
    }, { status: 503 });
  }
}
