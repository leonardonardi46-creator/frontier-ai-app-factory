import { NextResponse } from "next/server";
import { createSession, isSameOrigin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { apiError, forbidden, readJson } from "@/lib/http";
import { credentialsSchema } from "@/lib/schemas";
import { enforceRateLimit } from "@/lib/rate-limit";
import { verifyPassword } from "@/lib/password";

export async function POST(request: Request) {
  if (!isSameOrigin(request)) return forbidden();
  const limited = await enforceRateLimit(request, "auth-login", 10, 15 * 60);
  if (limited) return limited;
  try {
    const { email, password } = credentialsSchema.parse(await readJson(request));
    const user = await getDb().user.findUnique({ where: { email } });
    if (!user || !(await verifyPassword(password, user.passwordHash))) {
      return NextResponse.json({ error: "Email or password is incorrect" }, { status: 401 });
    }
    await createSession(user.id);
    return NextResponse.json({
      user: { id: user.id, email: user.email, role: user.role },
    });
  } catch (error) {
    return apiError(error);
  }
}
