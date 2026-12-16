import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  findMany: vi.fn(),
  auditCreate: vi.fn(),
  chat: vi.fn(),
  chatWithTools: vi.fn(),
  executePluginAction: vi.fn(),
}));

vi.mock("@/lib/db", () => ({
  getDb: () => ({
    pluginConnection: { findMany: mocks.findMany },
    pluginAuditLog: { create: mocks.auditCreate },
  }),
}));

vi.mock("@/lib/ai/provider", () => ({
  NvidiaProvider: class {
    chat = mocks.chat;
    chatWithTools = mocks.chatWithTools;
  },
}));

vi.mock("@/lib/plugins/execute", () => ({
  executePluginAction: mocks.executePluginAction,
}));

import { chatWithUserPlugins } from "@/lib/plugins/copilot";

const connection = {
  id: "connection-12345678",
  userId: "user-1",
  provider: "github",
  accountLabel: "GitHub account",
  encryptedCredential: "v1.encrypted",
  metadata: { login: "test-user" },
};

const repositoryCall = {
  id: "call-1",
  type: "function" as const,
  function: {
    name: "frontier_github_list_repositories_connection-12345678",
    arguments: "{}",
  },
};

describe("Copilot plugin tool orchestration", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findMany.mockResolvedValue([connection]);
    mocks.auditCreate.mockResolvedValue({});
    mocks.executePluginAction.mockResolvedValue([{ name: "test-user/demo" }]);
  });

  it("executes a tool for the current user's connection and audits the result", async () => {
    mocks.chatWithTools
      .mockResolvedValueOnce({ content: "", toolCalls: [repositoryCall] })
      .mockResolvedValueOnce({ content: "Ho trovato il repository.", toolCalls: [] });

    const result = await chatWithUserPlugins("user-1", [{ role: "user", content: "Mostrami i repository" }]);

    expect(result).toBe("Ho trovato il repository.");
    expect(mocks.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { userId: "user-1" },
      take: 10,
    }));
    expect(mocks.chatWithTools.mock.calls[0]?.[1]).toEqual(expect.arrayContaining([
      expect.objectContaining({
        function: expect.objectContaining({ name: repositoryCall.function.name }),
      }),
    ]));
    expect(mocks.executePluginAction).toHaveBeenCalledWith(connection, "list_repositories", {});
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: {
        userId: "user-1",
        provider: "github",
        action: "list_repositories",
        outcome: "success",
        details: { connectionId: connection.id, source: "copilot" },
      },
    });
    const transcript = mocks.chatWithTools.mock.calls[1]?.[0];
    expect(transcript).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "tool", tool_call_id: "call-1", content: '[{"name":"test-user/demo"}]' }),
    ]));
  });

  it("does not execute a tool name that is not in the authorized connection lookup", async () => {
    mocks.chatWithTools
      .mockResolvedValueOnce({
        content: "",
        toolCalls: [{
          id: "call-evil",
          type: "function",
          function: { name: "frontier_github_delete_repository_connection-12345678", arguments: "{}" },
        }],
      })
      .mockResolvedValueOnce({ content: "Non posso eseguire quell'azione.", toolCalls: [] });

    const result = await chatWithUserPlugins("user-1", [{ role: "user", content: "Elimina il repository" }]);

    expect(result).toBe("Non posso eseguire quell'azione.");
    expect(mocks.executePluginAction).not.toHaveBeenCalled();
    expect(mocks.auditCreate).not.toHaveBeenCalled();
    expect(mocks.chatWithTools.mock.calls[1]?.[0]).toEqual(expect.arrayContaining([
      expect.objectContaining({
        role: "tool",
        tool_call_id: "call-evil",
        content: JSON.stringify({ error: "Strumento non autorizzato." }),
      }),
    ]));
  });

  it("records failed plugin actions without exposing credentials", async () => {
    mocks.executePluginAction.mockRejectedValue(new Error("GitHub ha risposto con HTTP 403"));
    mocks.chatWithTools
      .mockResolvedValueOnce({ content: "", toolCalls: [repositoryCall] })
      .mockResolvedValueOnce({ content: "GitHub ha negato l'accesso.", toolCalls: [] });

    const result = await chatWithUserPlugins("user-1", [{ role: "user", content: "Mostrami i repository" }]);

    expect(result).toBe("GitHub ha negato l'accesso.");
    expect(mocks.auditCreate).toHaveBeenCalledWith({
      data: {
        userId: "user-1",
        provider: "github",
        action: "list_repositories",
        outcome: "error",
        details: { connectionId: connection.id, source: "copilot" },
      },
    });
    const transcript = mocks.chatWithTools.mock.calls[1]?.[0];
    const toolResult = transcript.find((message: { role: string; tool_call_id?: string }) => message.role === "tool" && message.tool_call_id === "call-1");
    expect(toolResult.content).toContain("HTTP 403");
    expect(JSON.stringify(toolResult)).not.toContain(connection.encryptedCredential);
  });

  it("uses the normal NVIDIA chat path when the user has no connected plugins", async () => {
    mocks.findMany.mockResolvedValue([]);
    mocks.chat.mockResolvedValue("Risposta senza strumenti.");

    const result = await chatWithUserPlugins("user-1", [{ role: "user", content: "Ciao" }], "nvidia/test-chat");

    expect(result).toBe("Risposta senza strumenti.");
    expect(mocks.chat).toHaveBeenCalledWith([{ role: "user", content: "Ciao" }], "nvidia/test-chat", undefined);
    expect(mocks.chatWithTools).not.toHaveBeenCalled();
  });
});
