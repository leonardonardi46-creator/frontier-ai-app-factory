import { NextResponse } from "next/server";
import { getD1Database } from "@/lib/d1";

type RateLimitRow = { count: number; windowStart: number };

const encoder = new TextEncoder();

async function digest(value: string) {
  const bytes = await crypto.subtle.digest("SHA-256", encoder.encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * Fixed-window limiter backed by one atomic D1 UPSERT.
 * Unauthenticated routes are keyed by Cloudflare's client IP; authenticated
 * routes use the account ID so users behind a shared network do not compete.
 * Only a SHA-256 digest is stored; raw IP addresses and user IDs are not persisted.
 */
export async function enforceRateLimit(
  request: Request,
  scope: string,
  limit: number,
  windowSeconds: number,
  userId?: string,
) {
  const db = getD1Database();
  if (!db) throw new Error("Cloudflare D1 binding DB is unavailable for rate limiting");

  const ip = request.headers.get("cf-connecting-ip")?.trim() || request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
  const identity = userId ? `user:${userId}` : `ip:${ip}`;
  const key = await digest(`${scope}:${identity}`);
  const now = Math.floor(Date.now() / 1000);
  const windowStart = Math.floor(now / windowSeconds) * windowSeconds;

  const row = await db.prepare(
    'INSERT INTO "RateLimitBucket" ("key", "windowStart", "count") VALUES (?, ?, 1) ' +
    'ON CONFLICT("key") DO UPDATE SET ' +
    '"count" = CASE WHEN "RateLimitBucket"."windowStart" <> excluded."windowStart" THEN 1 ELSE "RateLimitBucket"."count" + 1 END, ' +
    '"windowStart" = excluded."windowStart" ' +
    'RETURNING "count", "windowStart"',
  ).bind(key, windowStart).first<RateLimitRow>();

  if (!row) throw new Error("D1 rate-limit operation returned no result");
  if (row.count <= limit) return null;

  const retryAfter = Math.max(1, windowStart + windowSeconds - now);
  return NextResponse.json(
    { error: "Too many requests. Please try again later." },
    { status: 429, headers: { "Retry-After": String(retryAfter) } },
  );
}
