import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ queryRaw: vi.fn() }));

vi.mock("@/lib/db", () => ({
  getDb: () => ({ $queryRaw: mocks.queryRaw }),
}));

import { hashPassword, verifyPassword } from "@/lib/password";

describe("PostgreSQL password hashing", () => {
  beforeEach(() => mocks.queryRaw.mockReset());

  it("creates a bcrypt hash using pgcrypto without hashing in the Worker", async () => {
    const hash = "$2a$12$example-hash";
    mocks.queryRaw.mockResolvedValue([{ passwordHash: hash }]);

    await expect(hashPassword("correct horse battery staple")).resolves.toBe(hash);

    const [query, ...values] = mocks.queryRaw.mock.calls[0];
    expect(query.join(" ")).toContain("crypt(");
    expect(query.join(" ")).toContain("gen_salt('bf'");
    expect(values).toEqual(["correct horse battery staple", 12]);
  });

  it("verifies the supplied password against the stored bcrypt hash in PostgreSQL", async () => {
    mocks.queryRaw.mockResolvedValue([{ valid: true }]);

    await expect(verifyPassword("correct horse battery staple", "$2a$12$stored-hash")).resolves.toBe(true);

    const [query, ...values] = mocks.queryRaw.mock.calls[0];
    expect(query.join(" ")).toContain("crypt(");
    expect(values).toEqual(["correct horse battery staple", "$2a$12$stored-hash", "$2a$12$stored-hash"]);
  });

  it("rejects a password when PostgreSQL reports a mismatch", async () => {
    mocks.queryRaw.mockResolvedValue([{ valid: false }]);
    await expect(verifyPassword("wrong password", "$2a$12$stored-hash")).resolves.toBe(false);
  });

  it("fails closed when the hash query returns no result", async () => {
    mocks.queryRaw.mockResolvedValue([]);
    await expect(hashPassword("password")).rejects.toThrow("PostgreSQL did not return a password hash");
    await expect(verifyPassword("password", "$2a$12$hash")).resolves.toBe(false);
  });
});
