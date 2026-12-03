import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@prisma/adapter-d1", () => ({
  PrismaD1: class {
    constructor(readonly binding: unknown) {}
  },
}));

vi.mock("@/generated/prisma/client", () => ({
  PrismaClient: class {
    constructor(readonly options: unknown) {}
  },
}));

vi.mock("@/lib/d1", () => ({
  getD1Database: vi.fn(),
}));

import { getD1Database } from "@/lib/d1";
import { getDb } from "@/lib/db";

describe("getDb request isolation", () => {
  beforeEach(() => {
    vi.mocked(getD1Database).mockReset();
    vi.mocked(getD1Database).mockReturnValue({ prepare: vi.fn() } as never);
  });

  it("creates a fresh Prisma client instead of sharing one across Worker requests", () => {
    const first = getDb();
    const second = getDb();

    expect(first).not.toBe(second);
  });

  it("fails closed when the Cloudflare D1 binding is unavailable", () => {
    vi.mocked(getD1Database).mockReturnValue(null);
    expect(() => getDb()).toThrow(/D1 binding DB is unavailable/);
  });
});
