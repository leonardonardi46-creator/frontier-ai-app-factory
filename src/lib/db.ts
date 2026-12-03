import { PrismaD1 } from "@prisma/adapter-d1";
import { PrismaClient } from "@/generated/prisma/client";
import { getD1Database } from "@/lib/d1";

const log = process.env.NODE_ENV === "development" ? ["error", "warn"] as const : ["error"] as const;

/**
 * Build a Prisma client from the D1 binding for the current request.
 *
 * Do not keep this client on globalThis: a Workers isolate serves concurrent
 * requests, while the D1 binding is request-context scoped. Reusing a global
 * PrismaD1 adapter can carry a binding/Promise across request contexts and
 * trigger "Cannot resolve a Promise using a different request context".
 */
export function getDb(): PrismaClient {
  const binding = getD1Database();
  if (!binding) {
    throw new Error("Cloudflare D1 binding DB is unavailable; this application requires the Cloudflare Workers runtime");
  }
  const adapter = new PrismaD1(binding as unknown as ConstructorParameters<typeof PrismaD1>[0]);
  return new PrismaClient({ adapter, log: [...log] });
}
