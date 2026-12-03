import { PrismaD1 } from "@prisma/adapter-d1";
import { PrismaClient } from "@/generated/prisma/client";
import { getD1Database } from "@/lib/d1";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

const log = process.env.NODE_ENV === "development" ? ["error", "warn"] as const : ["error"] as const;

export function getDb(): PrismaClient {
  const binding = getD1Database();
  if (!binding) {
    throw new Error("Cloudflare D1 binding DB is unavailable; this application requires the Cloudflare Workers runtime");
  }
  if (!globalForPrisma.prisma) {
    const adapter = new PrismaD1(binding as unknown as ConstructorParameters<typeof PrismaD1>[0]);
    globalForPrisma.prisma = new PrismaClient({ adapter, log: [...log] });
  }
  return globalForPrisma.prisma;
}
