import { NextResponse } from "next/server";
import { createSession, isSameOrigin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { apiError, forbidden, readJson } from "@/lib/http";
import { credentialsSchema } from "@/lib/schemas";
import { enforceRateLimit } from "@/lib/rate-limit";
import { hashPassword } from "@/lib/password";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return forbidden();
  const limited = await enforceRateLimit(request, "auth-register", 5, 60 * 60);
  if (limited) return limited;
  try {
    const { email, password } = credentialsSchema.parse(await readJson(request));
    const passwordHash = await hashPassword(password);
    const user = await getDb().user.create({
      data: { email, passwordHash },
      select: { id: true, email: true, role: true },
    });
    await createSession(user.id);
    return NextResponse.json({ user }, { status: 201 });
  } catch (error) {
    if (
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      error.code === "P2002"
    ) {
      return NextResponse.json({ error: "An account with this email already exists" }, { status: 409 });
    }
    return apiError(error);
  }
}
