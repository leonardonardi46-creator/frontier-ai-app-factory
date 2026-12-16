import { randomUUID } from "node:crypto";
import pg from "pg";

const { Pool } = pg;
const origin = "https://frontier-ai-app-factory-staging.n8k7btm4s6.workers.dev";
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const email = "staging-smoke-" + randomUUID() + "@example.test";
const password = "FRONTIER-staging-smoke-" + randomUUID() + "-Aa9!";
let userId;
let cookie;
let projectId;
let attachment;

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

function headers(extra = {}) {
  return {
    Origin: origin,
    ...(cookie ? { Cookie: cookie } : {}),
    ...extra,
  };
}

async function request(path, options = {}) {
  const response = await fetch(origin + path, {
    ...options,
    headers: headers({
      ...(options.body && !(options.body instanceof Buffer) ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    }),
    signal: AbortSignal.timeout(120_000),
  });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = { raw: raw.slice(0, 500) }; }
  if (!response.ok) {
    throw new Error(path + " returned HTTP " + response.status + ": " + (data.error || data.raw || "request failed"));
  }
  return { response, data };
}

try {
  ensure(Boolean(process.env.DATABASE_URL), "DATABASE_URL is required for disposable-user cleanup");

  const providers = await request("/api/ai/providers");
  const nvidia = providers.data.providers?.find((provider) => provider.id === "nvidia");
  ensure(providers.data.defaultProvider === "nvidia" && nvidia?.configured === true, "NVIDIA provider is not configured");

  const registered = await request("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  ensure(registered.response.status === 201, "Staging test account registration failed");
  userId = registered.data.user?.id;
  ensure(Boolean(userId), "Registration returned no user ID");
  const setCookie = registered.response.headers.get("set-cookie") || "";
  const match = setCookie.match(/(?:^|,\s*)([^=;,]+=[^;]*)/);
  cookie = match?.[1];
  ensure(Boolean(cookie), "Registration returned no session cookie");

  const aiTest = await request("/api/ai/test", {
    method: "POST",
    body: JSON.stringify({}),
  });
  ensure(aiTest.data.ok === true && Boolean(aiTest.data.model), "NVIDIA inference verification failed");
  console.log("PASS NVIDIA authenticated inference: " + aiTest.data.model);

  const login = await request("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  ensure(login.data.user?.id === userId, "PostgreSQL-backed password login failed");
  console.log("PASS PostgreSQL-backed password registration and login");

  const pluginCatalog = await request("/api/plugins");
  ensure(pluginCatalog.data.encryptionConfigured === true, "Plugin credential vault is not available in the staging Worker");
  ensure(pluginCatalog.data.plugins?.some((plugin) => plugin.id === "openapi"), "Custom OpenAPI connector is missing from the catalog");
  const openApiSpec = JSON.stringify({
    openapi: "3.0.3",
    info: { title: "FRONTIER smoke API", version: "1.0.0" },
    paths: { "/health": { get: { operationId: "healthCheck", summary: "Health check" } } },
  });
  const customConnection = await request("/api/plugins/connections", {
    method: "POST",
    body: JSON.stringify({
      provider: "openapi",
      token: "frontier-openapi-smoke-token",
      customName: "FRONTIER smoke API",
      baseUrl: "https://api.example.com/v1",
      specJson: openApiSpec,
    }),
  });
  const customConnectionId = customConnection.data.connection?.id;
  ensure(Boolean(customConnectionId) && customConnection.data.connection.provider === "openapi", "Custom OpenAPI connection was not created");
  ensure(!("encryptedCredential" in customConnection.data.connection), "Encrypted plugin credentials leaked to the API response");
  const connectedPlugins = await request("/api/plugins");
  ensure(connectedPlugins.data.connections?.some((connection) => connection.id === customConnectionId && connection.metadata?.operations?.[0]?.id === "healthcheck"),
    "Custom OpenAPI metadata was not persisted");
  await request("/api/plugins/connections/" + encodeURIComponent(customConnectionId), { method: "DELETE" });
  const pluginAudit = await request("/api/plugins");
  ensure(pluginAudit.data.activity?.some((item) => item.provider === "openapi" && item.action === "connect")
    && pluginAudit.data.activity?.some((item) => item.provider === "openapi" && item.action === "disconnect"),
    "Plugin connection lifecycle was not written to the audit trail");
  console.log("PASS plugin vault, encrypted custom OpenAPI connection and audit trail");

  const created = await request("/api/projects", {
    method: "POST",
    body: JSON.stringify({ name: "FRONTIER staging smoke test", description: "Disposable automated staging test" }),
  });
  projectId = created.data.project?.id;
  ensure(Boolean(projectId), "Project creation returned no ID");
  console.log("PASS Neon: disposable user and project created");

  const filePath = "chat/" + projectId + "/" + randomUUID() + "-staging.txt";
  const fileBody = Buffer.from("FRONTIER attachment smoke test: cobalt lighthouse");
  const uploadResponse = await fetch(
    origin + "/api/projects/" + projectId + "/ai/files?operation=single&pathname=" + encodeURIComponent(filePath) + "&size=" + fileBody.byteLength,
    {
      method: "POST",
      headers: headers({ "Content-Type": "text/plain" }),
      body: fileBody,
      signal: AbortSignal.timeout(60_000),
    },
  );
  ensure(uploadResponse.ok, "R2 attachment upload failed: HTTP " + uploadResponse.status);
  attachment = { pathname: filePath, name: "staging.txt" };
  console.log("PASS R2: attachment upload");

  const chat = await request("/api/projects/" + projectId + "/copilot", {
    method: "POST",
    body: JSON.stringify({
      message: "Riassumi in una frase il file allegato e includi la parola cobalt.",
      attachments: [attachment],
      history: [],
    }),
  });
  ensure(chat.data.intent === "chat" && typeof chat.data.message === "string" && chat.data.message.trim().length > 0,
    "Unified Copilot chat did not return a valid response");
  console.log("PASS Copilot chat with R2 attachment");

  const build = await request("/api/projects/" + projectId + "/copilot", {
    method: "POST",
    body: JSON.stringify({
      message: "Crea una piccola app contatore React funzionante con titolo 'Smoke Test', numero iniziale 0 e pulsanti Incrementa e Azzera. Restituisci il componente TSX completo.",
      history: [{ role: "user", content: "Voglio una demo minima e funzionante." }, { role: "assistant", content: "Creo una demo React." }],
    }),
  });
  ensure(build.data.intent === "build" && typeof build.data.code === "string" && build.data.code.trim().length > 100,
    "Unified Copilot builder did not generate source code");
  console.log("PASS Copilot builder generated " + build.data.code.length + " characters");

  const preview = await request("/api/projects/" + projectId + "/preview", {
    method: "POST",
    body: JSON.stringify({ code: build.data.code }),
  });
  ensure(preview.data.source === build.data.code, "Generated source failed preview validation");
  console.log("PASS generated app preview source validation");

  const projectRead = await request("/api/projects/" + projectId);
  ensure(projectRead.data.project?.currentCode === build.data.code, "Generated source was not persisted in Neon");
  console.log("PASS Neon: generated source persisted");

  const conversationId = randomUUID();
  const savedConversation = await request("/api/ai/conversations", {
    method: "PUT",
    body: JSON.stringify({
      id: conversationId,
      title: "FRONTIER staging smoke test",
      messages: [
        { role: "user", mode: "chat", content: "Verifica persistenza conversazione" },
        { role: "assistant", mode: "chat", content: "Persistenza verificata" },
        { role: "user", mode: "build", content: "Genera contatore" },
      ],
    }),
  });
  ensure(savedConversation.data.success === true, "Conversation save failed");
  const conversations = await request("/api/ai/conversations");
  const saved = conversations.data.conversations?.find((item) => item.id === conversationId);
  ensure(saved?.messages?.length === 3 && saved.messages[2].mode === "build", "Conversation history was not persisted correctly");
  console.log("PASS Neon: Copilot conversation and unified modes persisted");

  console.log("STAGING_FUNCTIONAL_SMOKE_TEST=PASS");
} finally {
  if (attachment && projectId && cookie) {
    try {
      await request("/api/projects/" + projectId + "/ai/files", {
        method: "DELETE",
        body: JSON.stringify(attachment),
      });
    } catch (error) {
      console.error("WARNING: R2 test attachment cleanup failed:", error instanceof Error ? error.message : "unknown error");
    }
  }
  if (userId) {
    try {
      await pool.query('DELETE FROM "User" WHERE id = $1', [userId]);
      console.log("PASS cleanup: disposable staging user and dependent records deleted");
    } catch (error) {
      console.error("ERROR: disposable staging user cleanup failed");
      throw error;
    }
  }
  await pool.end();
}
