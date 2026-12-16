import { afterEach, describe, expect, it, vi } from "vitest";

const decryptMock = vi.hoisted(() => vi.fn(async (_value: string, ownerId: string) => "token-for-" + ownerId));

vi.mock("@/lib/plugins/crypto", () => ({
  decryptPluginCredential: decryptMock,
}));

import { executePluginAction } from "@/lib/plugins/execute";

const connection = (provider: string, metadata: unknown = {}) => ({
  userId: "user-42",
  provider,
  encryptedCredential: "v1.encrypted",
  metadata,
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("plugin action execution", () => {
  it("reads GitHub issues using the credential owner and maps the response", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify([
      { number: 7, title: "Bug", state: "open", html_url: "https://github.com/acme/app/issues/7", labels: [{ name: "bug" }] },
    ])));
    vi.stubGlobal("fetch", fetchMock);

    const result = await executePluginAction(connection("github"), "list_issues", { owner: "acme", repo: "app" });

    expect(decryptMock).toHaveBeenCalledWith("v1.encrypted", "user-42");
    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.github.com/repos/acme/app/issues?state=open&per_page=30",
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: "Bearer token-for-user-42" }) }),
    );
    expect(result).toEqual([{
      number: 7,
      title: "Bug",
      state: "open",
      url: "https://github.com/acme/app/issues/7",
      labels: [{ name: "bug" }],
    }]);
  });

  it("rejects unsafe GitHub repository paths before making a request", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    await expect(executePluginAction(connection("github"), "read_file", {
      owner: "acme",
      repo: "app",
      path: "../secrets",
    })).rejects.toThrow(/Percorso file non valido/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lists Dropbox files in the requested folder with a user-bound token", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      entries: [{ name: "report.pdf", path_display: "/Reports/report.pdf", ".tag": "file", size: 1234 }],
    })));
    vi.stubGlobal("fetch", fetchMock);

    const result = await executePluginAction(connection("dropbox"), "list_files", { path: "/Reports" });

    expect(fetchMock).toHaveBeenCalledWith(
      "https://api.dropboxapi.com/2/files/list_folder",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({ Authorization: "Bearer token-for-user-42" }),
        body: JSON.stringify({ path: "/Reports", recursive: false, limit: 100 }),
      }),
    );
    expect(result).toEqual([{
      name: "report.pdf",
      path: "/Reports/report.pdf",
      type: "file",
      modifiedAt: undefined,
      size: 1234,
    }]);
  });

  it("reads Shopify products only from the connected shop", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      products: [{ id: 99, title: "Demo product", status: "active", vendor: "FRONTIER", product_type: "Digital", handle: "demo-product" }],
    })));
    vi.stubGlobal("fetch", fetchMock);

    const result = await executePluginAction(
      connection("shopify", { shopDomain: "frontier-demo.myshopify.com" }),
      "list_products",
      {},
    );

    expect(fetchMock).toHaveBeenCalledWith(
      "https://frontier-demo.myshopify.com/admin/api/2026-10/products.json?limit=50",
      expect.objectContaining({ headers: expect.objectContaining({ "X-Shopify-Access-Token": "token-for-user-42" }) }),
    );
    expect(result).toEqual([{
      id: 99,
      title: "Demo product",
      status: "active",
      vendor: "FRONTIER",
      productType: "Digital",
      handle: "demo-product",
    }]);
  });

  it("rejects unsupported actions and malformed Shopify shop domains", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);

    await expect(executePluginAction(connection("github"), "delete_repository", { owner: "acme", repo: "app" })).rejects.toThrow(/Azione non supportata/);
    await expect(executePluginAction(connection("shopify", { shopDomain: "attacker.example" }), "list_products", {})).rejects.toThrow(/Dominio Shopify non valido/);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not turn failed upstream responses into successful empty results", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response("forbidden", { status: 403 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(executePluginAction(connection("github"), "list_issues", { owner: "acme", repo: "app" })).rejects.toThrow(/HTTP 403/);
  });
});
