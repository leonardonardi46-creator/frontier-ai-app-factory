import { getCloudflareContext } from "@opennextjs/cloudflare";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";

type HyperdriveBinding = { connectionString?: string };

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

export function getDb() {
  return new PrismaClient({
    adapter: new PrismaPg({
      connectionString: resolveConnectionString(),
      max: 1,
      maxUses: 1,
    }),
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}
