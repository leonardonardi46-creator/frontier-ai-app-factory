import { createHash, randomBytes } from "node:crypto";

export const SESSION_COOKIE = "frontier_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 14;

export function createSessionToken() {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function hasRole(role: string, required: "USER" | "ADMIN") {
  return required === "USER" ? role === "USER" || role === "ADMIN" : role === "ADMIN";
}


/**
 * Validate browser mutations against the origin actually serving this request.
 * Using APP_URL here is brittle on Vercel because a project can be reached through
 * more than one valid production alias. Comparing with request.url keeps the
 * same-origin/CSRF check strict without pinning it to a stale deployment hostname.
 */
export function isSameOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const requestOrigin = new URL(request.url).origin;
    const configuredOrigin = process.env.APP_URL ? new URL(process.env.APP_URL).origin : null;
    return origin === new URL(origin).origin && (origin === requestOrigin || origin === configuredOrigin);
  } catch {
    return false;
  }
}
