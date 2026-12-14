import { NextResponse } from "next/server";
import type { Prisma } from "@/generated/prisma/client";
import { z } from "zod";
import { getCurrentUser, isSameOrigin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { apiError, forbidden, readJson, unauthorized } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";
import { encryptPluginCredential } from "@/lib/plugins/crypto";
import { validatePluginCredential } from "@/lib/plugins/execute";
import { parseOpenApiConfig } from "@/lib/plugins/openapi";

const schema = z.object({
  provider: z.enum(["github", "dropbox", "shopify", "openapi"]),
  token: z.string().trim().min(10).max(8192),
  shopDomain: z.string().trim().max(255).optional(),
  customName: z.string().trim().max(80).optional(),
  baseUrl: z.string().trim().max(500).optional(),
  specJson: z.string().max(150_000).optional(),
}).strict();

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const limited = await enforceRateLimit(request, "plugin-connect", 10, 600, user.id);
  if (limited) return limited;

  try {
    if (!/^[a-fA-F0-9]{64}$/.test(process.env.PLUGIN_ENCRYPTION_KEY || "")) {
      return NextResponse.json({ error: "Il vault plugin non è ancora configurato sul server." }, { status: 503 });
    }
    const input = schema.parse(await readJson(request));
    let accountLabel: string;
    let metadata: Prisma.InputJsonValue;
    try {
      if (input.provider === "openapi") {
        const config = parseOpenApiConfig({ name: input.customName || "", baseUrl: input.baseUrl || "", specJson: input.specJson || "" });
        accountLabel = config.name;
        metadata = config as unknown as Prisma.InputJsonValue;
      } else {
        const validated = await validatePluginCredential(input.provider, input.token, input.shopDomain);
        accountLabel = validated.accountLabel;
        metadata = validated.metadata;
      }
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : "Token non valido." }, { status: 400 });
    }
    const encryptedCredential = await encryptPluginCredential(input.token, user.id);
    const db = getDb();
    const connection = await db.pluginConnection.upsert({
      where: { userId_provider_accountLabel: { userId: user.id, provider: input.provider, accountLabel } },
      create: { userId: user.id, provider: input.provider, accountLabel, encryptedCredential, metadata },
      update: { encryptedCredential, metadata },
      select: { id: true, provider: true, accountLabel: true, metadata: true, createdAt: true },
    });
    await db.pluginAuditLog.create({
      data: { userId: user.id, provider: input.provider, action: "connect", outcome: "success", details: { connectionId: connection.id } },
    });
    return NextResponse.json({ connection });
  } catch (error) {
    return apiError(error);
  }
}