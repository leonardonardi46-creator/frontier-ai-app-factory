import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@prisma/adapter-pg", () => ({
  PrismaPg: class {
    constructor(readonly options: unknown) {}
  },
}));

vi.mock("@/generated/prisma/client", () => ({
  PrismaClient: class {
    constructor(readonly options: unknown) {}
    $disconnect = vi.fn().mockResolvedValue(undefined);
  },
}));

vi.mock("@opennextjs/cloudflare", () => ({
  getCloudflareContext: vi.fn(),
}));

vi.mock("next/server", () => ({
  after: vi.fn(),
}));

import { getCloudflareContext } from "@opennextjs/cloudflare";
import { after } from "next/server";
import { getDb } from "@/lib/db";

describe("getDb request isolation", () => {
  beforeEach(() => {
    vi.mocked(getCloudflareContext).mockReset();
    vi.mocked(after).mockReset();
    vi.mocked(getCloudflareContext).mockReturnValue({
      env: { HYPERDRIVE: { connectionString: "postgresql://frontier:frontier@127.0.0.1:5432/frontier" } },
    } as never);
  });

  it("creates a fresh Prisma client for each Worker request context", () => {
    const first = getDb();
    const second = getDb();
    expect(first).not.toBe(second);
    expect(after).toHaveBeenCalledTimes(2);
  });

  it("fails closed when the Cloudflare Hyperdrive binding is unavailable", () => {
    vi.mocked(getCloudflareContext).mockReturnValue({ env: {} } as never);
    expect(() => getDb()).toThrow(/Hyperdrive binding HYPERDRIVE is unavailable/);
  });
});
