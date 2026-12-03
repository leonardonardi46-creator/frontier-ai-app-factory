import { after } from "next/server";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { getCloudflareContext } from "@opennextjs/cloudflare";

const log = process.env.NODE_ENV === "development" ? ["error", "warn"] as const : ["error"] as const;

type HyperdriveBinding = { connectionString: string };

export function getDb(): PrismaClient {
  const { env } = getCloudflareContext();
  const hyperdrive = (env as unknown as { HYPERDRIVE?: HyperdriveBinding }).HYPERDRIVE;
  if (!hyperdrive?.connectionString) {
    throw new Error("Cloudflare Hyperdrive binding HYPERDRIVE is unavailable");
  }

  const prisma = new PrismaClient({
    adapter: new PrismaPg({ connectionString: hyperdrive.connectionString, max: 1 }),
    log: [...log],
  });
  after(() => prisma.$disconnect());
  return prisma;
}
