import { spawnSync } from "node:child_process";

function validateMigrationEnvironment(env) {
  if (env.ALLOW_DATABASE_MIGRATIONS !== "1") {
    throw new Error("Database migrations are disabled by default. Set ALLOW_DATABASE_MIGRATIONS=1 only after verifying the target database.");
  }
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
  let url;
  try {
    url = new URL(env.DATABASE_URL);
  } catch {
    throw new Error("DATABASE_URL is not a valid PostgreSQL URL.");
  }
  if (url.protocol !== "postgresql:" && url.protocol !== "postgres:") {
    throw new Error("DATABASE_URL must use PostgreSQL.");
  }
  if (url.hostname.toLowerCase().includes("-pooler")) {
    throw new Error("Refusing migrations through a pooled Neon endpoint; use the approved direct connection.");
  }
}

try {
  validateMigrationEnvironment(process.env);
} catch (error) {
  console.error("Migration safety guard:", error instanceof Error ? error.message : "invalid database target");
  process.exit(1);
}

const result = spawnSync("npx", ["prisma", "migrate", "deploy"], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
if (result.error) {
  console.error("Unable to start Prisma migrations:", result.error.message);
  process.exit(1);
}
process.exit(result.status ?? 1);
