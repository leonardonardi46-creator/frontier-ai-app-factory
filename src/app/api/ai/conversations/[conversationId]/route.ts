import { NextResponse } from "next/server";
import { getCurrentUser, isSameOrigin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { forbidden, unauthorized } from "@/lib/http";

type RouteContext = { params: Promise<{ conversationId: string }> };

export async function DELETE(request: Request, { params }: RouteContext) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const { conversationId } = await params;
  const result = await getDb().copilotConversation.deleteMany({
    where: { id: conversationId, userId: user.id },
  });
  if (!result.count) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  return NextResponse.json({ success: true });
}
