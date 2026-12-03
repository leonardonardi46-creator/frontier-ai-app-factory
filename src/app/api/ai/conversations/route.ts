import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser, isSameOrigin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { apiError, forbidden, readJson, unauthorized } from "@/lib/http";

export const dynamic = "force-dynamic";

const conversationSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).max(100),
  messages: z.array(z.object({
    role: z.enum(["user", "assistant"]),
    content: z.string().trim().min(1).max(40000),
    mode: z.enum(["build", "chat"]).optional().default("chat"),
    attachments: z.array(z.object({
      pathname: z.string().min(1).max(1024),
      name: z.string().trim().min(1).max(255),
      size: z.number().int().nonnegative().max(600 * 1024 ** 3).optional(),
      contentType: z.string().max(255).optional(),
    }).strict()).max(10).optional().default([]),
  }).strict()).max(80),
}).strict();

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const conversations = await getDb().copilotConversation.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: "desc" },
    take: 40,
    select: {
      id: true, title: true, createdAt: true, updatedAt: true,
      messages: { orderBy: { sequence: "asc" }, select: { sequence: true, role: true, content: true, mode: true, attachments: true } },
    },
  });
  return NextResponse.json({ conversations });
}

export async function PUT(request: Request) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  try {
    const input = conversationSchema.parse(await readJson(request));
    await getDb().$transaction(async (tx) => {
      const existing = await tx.copilotConversation.findFirst({
        where: { id: input.id, userId: user.id }, select: { id: true },
      });
      if (existing) {
        await tx.copilotConversation.update({ where: { id: existing.id }, data: { title: input.title } });
        await tx.copilotMessage.deleteMany({ where: { conversationId: existing.id } });
      } else {
        await tx.copilotConversation.create({ data: { id: input.id, title: input.title, userId: user.id } });
      }
      if (input.messages.length) {
        await tx.copilotMessage.createMany({
          data: input.messages.map((message, sequence) => ({
            conversationId: input.id, sequence, role: message.role, content: message.content, mode: message.mode, attachments: message.attachments,
          })),
        });
      }
    });
    return NextResponse.json({ success: true, id: input.id });
  } catch (error) {
    return apiError(error);
  }
}
