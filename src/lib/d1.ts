import { getCloudflareContext } from "@opennextjs/cloudflare";

export type D1PreparedStatement = {
  bind(...values: unknown[]): D1PreparedStatement;
};

export type D1DatabaseBinding = {
  prepare(query: string): D1PreparedStatement;
  batch<T = unknown>(statements: D1PreparedStatement[]): Promise<T[]>;
};

export function getD1Database(): D1DatabaseBinding | null {
  if (process.env.FRONTIER_DB_DRIVER !== "d1") return null;
  try {
    const binding = (getCloudflareContext().env as unknown as {
      DB?: D1DatabaseBinding;
    }).DB;
    return binding ?? null;
  } catch {
    return null;
  }
}
