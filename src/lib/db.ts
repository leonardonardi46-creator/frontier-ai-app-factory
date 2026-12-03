import { getCloudflareContext } from "@opennextjs/cloudflare";
import { PrismaD1 } from "@prisma/adapter-d1";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient as D1PrismaClient } from "@/generated/d1-prisma/client";
import { PrismaClient as PgPrismaClient } from "@/generated/prisma/client";
import { getD1Database } from "@/lib/d1";

type HyperdriveBinding = { connectionString?: string };
type AppPrismaClient = PgPrismaClient;

const globalForPrisma = globalThis as unknown as {
  d1Prisma?: AppPrismaClient;
  pgPrisma?: AppPrismaClient;
};

const log = process.env.NODE_ENV === "development" ? ["error", "warn"] as const : ["error"] as const;

function resolveConnectionString() {
  let connectionString = process.env.DATABASE_URL;
  try {
    const binding = (getCloudflareContext().env as unknown as {
      HYPERDRIVE?: HyperdriveBinding;
    }).HYPERDRIVE;
    if (binding?.connectionString) connectionString = binding.connectionString;
  } catch {
    // Next.js development and Node.js tests use DATABASE_URL directly.
  }
  if (!connectionString) {
    throw new Error("Neither the Cloudflare HYPERDRIVE binding nor DATABASE_URL is configured");
  }
  return connectionString;
}

export function getDb(): AppPrismaClient {
  if (process.env.FRONTIER_DB_DRIVER === "d1") {
    const binding = getD1Database();
    if (!binding) throw new Error("FRONTIER_DB_DRIVER is d1 but the Cloudflare DB binding is unavailable");
    if (!globalForPrisma.d1Prisma) {
      const adapter = new PrismaD1(binding as unknown as ConstructorParameters<typeof PrismaD1>[0]);
      globalForPrisma.d1Prisma = new D1PrismaClient({ adapter, log: [...log] }) as unknown as AppPrismaClient;
    }
    return globalForPrisma.d1Prisma;
  }

  if (!globalForPrisma.pgPrisma) {
    globalForPrisma.pgPrisma = new PgPrismaClient({
      adapter: new PrismaPg({
        connectionString: resolveConnectionString(),
        max: 1,
        maxUses: 1,
      }),
      log: [...log],
    });
  }
  return globalForPrisma.pgPrisma;
}
