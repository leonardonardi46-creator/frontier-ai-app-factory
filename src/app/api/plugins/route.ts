import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { PLUGIN_CATALOG } from "@/lib/plugins/catalog";
import { unauthorized } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const db = getDb();
  const [connections, activity] = await Promise.all([
    db.pluginConnection.findMany({
      where: { userId: user.id },
      select: { id: true, provider: true, accountLabel: true, metadata: true, createdAt: true, updatedAt: true },
      orderBy: { updatedAt: "desc" },
    }),
    db.pluginAuditLog.findMany({
      where: { userId: user.id },
      take: 20,
      orderBy: { createdAt: "desc" },
      select: { id: true, provider: true, action: true, outcome: true, createdAt: true },
    }),
  ]);
  return NextResponse.json({
    encryptionConfigured: /^[a-fA-F0-9]{64}$/.test(process.env.PLUGIN_ENCRYPTION_KEY || ""),
    plugins: PLUGIN_CATALOG,
    connections,
    activity,
  });
}