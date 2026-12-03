import { NextResponse } from "next/server";
import { getCurrentUser, hasRole, isSameOrigin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { restoreCheckpointWithSnapshots } from "@/lib/db-operations";
import { apiError, forbidden, unauthorized } from "@/lib/http";

type RouteContext = { params: Promise<{ checkpointId: string }> };

export async function POST(request: Request, { params }: RouteContext) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  try {
    const { checkpointId } = await params;
    const checkpoint = await getDb().checkpoint.findFirst({
      where: {
        id: checkpointId,
        project: { ...(hasRole(user.role, "ADMIN") ? {} : { userId: user.id }) },
      },
    });
    if (!checkpoint) return NextResponse.json({ error: "Checkpoint not found" }, { status: 404 });
    await restoreCheckpointWithSnapshots(checkpoint);
    return NextResponse.json({ success: true, code: checkpoint.code });
  } catch (error) {
    return apiError(error);
  }
}
