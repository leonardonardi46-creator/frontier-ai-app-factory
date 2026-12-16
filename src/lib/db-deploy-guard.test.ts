import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("../../scripts/safe-db-deploy.mjs", import.meta.url));

function run(env: Record<string, string | undefined>) {
  return spawnSync(process.execPath, [script], {
    encoding: "utf8",
    env: { ...process.env, DATABASE_URL: "postgresql://frontier:fake@ep-wandering-fire-pooler.example.neon.tech/frontier", ...env },
  });
}

describe("database migration safety guard", () => {
  it("fails closed when the explicit migration opt-in is absent", () => {
    const result = run({ ALLOW_DATABASE_MIGRATIONS: "" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Database migrations are disabled by default");
  });

  it("rejects a pooled Neon endpoint even when explicitly enabled", () => {
    const result = run({ ALLOW_DATABASE_MIGRATIONS: "1" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("pooled Neon endpoint");
  });

  it("rejects a non-PostgreSQL connection string", () => {
    const result = spawnSync(process.execPath, [script], {
      encoding: "utf8",
      env: { ...process.env, ALLOW_DATABASE_MIGRATIONS: "1", DATABASE_URL: "https://example.com" },
    });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("must use PostgreSQL");
  });
});
