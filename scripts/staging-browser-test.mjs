import { randomUUID } from "node:crypto";
import pg from "pg";
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE_PATH || "playwright");

const { Pool } = pg;
const origin = "https://frontier-ai-app-factory-staging.n8k7btm4s6.workers.dev";
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const email = "staging-ui-" + randomUUID() + "@example.test";
const password = "FRONTIER-staging-ui-" + randomUUID() + "-Aa9!";
let userId;
let browser;

function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

async function api(path, options = {}) {
  const response = await fetch(origin + path, {
    ...options,
    headers: {
      Origin: origin,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.headers || {}),
    },
    signal: AbortSignal.timeout(180_000),
  });
  const raw = await response.text();
  let data;
  try { data = raw ? JSON.parse(raw) : {}; } catch { data = { raw: raw.slice(0, 500) }; }
  if (!response.ok) throw new Error(path + " returned HTTP " + response.status + ": " + (data.error || data.raw || "request failed"));
  return { response, data };
}

try {
  ensure(Boolean(process.env.DATABASE_URL), "DATABASE_URL is required for disposable staging cleanup");

  const registered = await api("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  userId = registered.data.user?.id;
  ensure(Boolean(userId), "Disposable UI test account registration failed");

  const authenticated = await api("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  ensure(authenticated.data.user?.id === userId, "PostgreSQL-backed password login failed");
  console.log("PASS browser test account registration and login");
  const cookies = registered.response.headers.getSetCookie?.() ?? [registered.response.headers.get("set-cookie") || ""];
  const sessionCookie = cookies.map((value) => value.split(";")[0]).find((value) => value && !value.startsWith("Path="));
  ensure(Boolean(sessionCookie && sessionCookie.includes("=")), "Registration did not return a session cookie");
  const [cookieName, ...cookieValueParts] = sessionCookie.split("=");
  const cookieValue = cookieValueParts.join("=");

  const created = await api("/api/projects", {
    method: "POST",
    headers: { Cookie: sessionCookie },
    body: JSON.stringify({ name: "FRONTIER visual smoke test", description: "Disposable browser test for Copilot builder and live preview." }),
  });
  const projectId = created.data.project?.id;
  ensure(Boolean(projectId), "Disposable project creation failed");

  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addCookies([{ name: cookieName, value: cookieValue, url: origin, httpOnly: true, secure: true, sameSite: "Lax" }]);
  const page = await context.newPage();
  const pluginCatalog = await api("/api/plugins", { headers: { Cookie: sessionCookie } });
  ensure(pluginCatalog.data.encryptionConfigured === true, "Staging plugin credential vault is not available to the Worker runtime");
  const pluginIds = new Set((pluginCatalog.data.plugins || []).map((plugin) => plugin.id));
  ensure(["github", "dropbox", "shopify"].every((id) => pluginIds.has(id)), "Plugin catalog is missing one or more initial connectors");
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  const conversationWrites = [];
  page.on("response", (response) => {
    if (response.url().includes("/api/ai/conversations") && response.request().method() === "PUT") {
      conversationWrites.push(response);
    }
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") consoleErrors.push(message.text()); });
  page.on("requestfailed", (request) => failedRequests.push(request.method() + " " + request.url() + " :: " + (request.failure()?.errorText || "failed")));

  await page.goto(origin + "/settings/plugins", { waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.getByRole("heading", { name: "Plugin e connessioni" }).waitFor({ state: "visible", timeout: 30_000 });
  await page.getByText("Vault cifrato attivo", { exact: false }).waitFor({ state: "visible", timeout: 15_000 });
  for (const name of ["GitHub", "Dropbox", "Shopify", "API personalizzata"]) {
    await page.getByText(name, { exact: true }).first().waitFor({ state: "visible", timeout: 15_000 });
  }

  await page.getByRole("button", { name: /API personalizzata/ }).click();
  await page.getByLabel("Nome servizio").fill("FRONTIER UI plugin smoke");
  await page.getByLabel("URL base HTTPS").fill("https://api.example.com/v1");
  await page.getByLabel("Specifica OpenAPI 3 in JSON").fill(JSON.stringify({
    openapi: "3.0.3",
    info: { title: "FRONTIER UI plugin smoke", version: "1.0.0" },
    paths: { "/health": { get: { operationId: "healthCheck", summary: "Health check" } } },
  }));
  await page.getByLabel("Bearer API token").fill("frontier-ui-plugin-smoke-token");
  await page.getByRole("button", { name: "Salva connessione" }).click();
  await page.getByRole("status").getByText("Servizio collegato.", { exact: false }).waitFor({ state: "visible", timeout: 30_000 });
  await page.getByText("FRONTIER UI plugin smoke", { exact: true }).waitFor({ state: "visible", timeout: 15_000 });
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Scollega servizio" }).click();
  await page.getByText("Nessun servizio collegato.", { exact: true }).waitFor({ state: "visible", timeout: 15_000 });
  console.log("PASS browser: custom OpenAPI connector created and disconnected through plugin settings UI");

  await page.goto(origin + "/copilot", { waitUntil: "domcontentloaded", timeout: 60_000 });
  const homeComposer = page.getByPlaceholder("Scrivi un messaggio… chiedi qualcosa o descrivi l’app che vuoi realizzare.");
  await homeComposer.waitFor({ state: "visible", timeout: 30_000 });
  ensure(await page.getByRole("button", { name: /Build App|AI Chat/ }).count() === 0,
    "The Copilot home still exposes separate Build App and AI Chat mode buttons");
  const projectsBeforeHomeChat = await api("/api/projects", { headers: { Cookie: sessionCookie } });
  const attachmentName = "frontier-home-attachment.txt";
  const attachmentContent = "FRONTIER_ATTACHMENT_SENTINEL_2026";
  const uploadResponsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/ai/attachments" && response.request().method() === "POST",
    { timeout: 60_000 },
  );
  await page.locator('input[type="file"]').setInputFiles({
    name: attachmentName,
    mimeType: "text/plain",
    buffer: Buffer.from(attachmentContent),
  });
  const uploadResponse = await uploadResponsePromise;
  const uploadPayload = await uploadResponse.json().catch(() => ({}));
  ensure(uploadResponse.ok() && typeof uploadPayload.pathname === "string" && uploadPayload.pathname.startsWith("chat/" + userId + "/"),
    "Standalone Copilot attachment was not stored in the user's R2 namespace");
  await page.getByText(attachmentName, { exact: true }).waitFor({ state: "visible", timeout: 15_000 });
  const homeChatPrompt = "Analizza il file allegato e dimmi in una frase cosa contiene. Non creare o modificare progetti.";
  await homeComposer.fill(homeChatPrompt);
  const homeCopilotResponsePromise = page.waitForResponse((response) =>
    new URL(response.url()).pathname === "/api/ai/copilot" && response.request().method() === "POST",
    { timeout: 120_000 },
  );
  await page.getByRole("button", { name: "Invia a FRONTIER Copilot" }).click();
  const homeCopilotResponse = await homeCopilotResponsePromise;
  const homeCopilotPayload = await homeCopilotResponse.json().catch(() => ({}));
  ensure(homeCopilotResponse.ok() && homeCopilotPayload.intent === "chat" && typeof homeCopilotPayload.message === "string" && Boolean(homeCopilotPayload.conversationId),
    "The unified home composer did not route a normal question to standalone chat: HTTP " + homeCopilotResponse.status() + " " + JSON.stringify(homeCopilotPayload).slice(0, 1000));
  const homeHistory = await api("/api/ai/conversations", { headers: { Cookie: sessionCookie } });
  const homeConversation = homeHistory.data.conversations?.find((item) => item.id === homeCopilotPayload.conversationId);
  const savedHomeUserMessage = homeConversation?.messages.find((message) => message.mode === "chat" && message.content.includes(homeChatPrompt));
  ensure(Boolean(savedHomeUserMessage), "The initial home chat turn was not persisted as a standalone conversation");
  ensure(Array.isArray(savedHomeUserMessage.attachments) && savedHomeUserMessage.attachments.some((attachment) => attachment.pathname === uploadPayload.pathname),
    "Standalone Copilot did not persist the R2 attachment reference with the conversation");
  const projectsAfterHomeChat = await api("/api/projects", { headers: { Cookie: sessionCookie } });
  ensure(projectsAfterHomeChat.data.projects?.length === projectsBeforeHomeChat.data.projects?.length,
    "A normal chat question unexpectedly created a project");
  await page.reload({ waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.getByText(homeChatPrompt, { exact: false }).waitFor({ state: "visible", timeout: 30_000 });
  await page.getByText(attachmentName, { exact: true }).waitFor({ state: "visible", timeout: 15_000 });
  ensure(new URL(page.url()).searchParams.get("conversation") === homeCopilotPayload.conversationId,
    "Standalone chat conversation was not restored after page reload");
  console.log("PASS browser: unified home composer routed a normal question to standalone chat without creating a project");
  console.log("PASS browser: standalone conversation persisted in Neon and restored after page reload");

  const prompt = "Crea direttamente una piccola app contatore React funzionante. Deve mostrare il titolo esatto 'FRONTIER UI TEST', il numero iniziale 0 e due pulsanti con testo esatto 'Incrementa' e 'Azzera'. Quando premo Incrementa il numero aumenta di uno; quando premo Azzera torna a zero. Restituisci il codice completo e assicurati che l'anteprima sia utilizzabile.";
  const navigation = await page.goto(origin + "/projects/" + projectId + "?ai=build&prompt=" + encodeURIComponent(prompt), { waitUntil: "domcontentloaded", timeout: 60_000 });
  console.log("BROWSER_NAVIGATION status=" + (navigation?.status() ?? "none") + " url=" + page.url() + " title=" + await page.title());

  try {
    await page.locator('button[aria-label="Project actions"]').waitFor({ state: "visible", timeout: 30_000 });
  } catch {
    const body = (await page.locator("body").innerText().catch(() => "")).slice(0, 2500);
    throw new Error("Authenticated project editor did not load. url=" + page.url() + " body=" + body + " pageErrors=" + pageErrors.join(" | ") + " consoleErrors=" + consoleErrors.slice(-12).join(" | ") + " failedRequests=" + failedRequests.slice(-12).join(" | "));
  }

  try {
    await page.locator('iframe[title="Isolated application preview"]').waitFor({ state: "attached", timeout: 180_000 });
  } catch {
    const alerts = await page.locator('[role="alert"]').allTextContents().catch(() => []);
    if (alerts.some((message) => /codice non valido/i.test(message))) {
      console.log("BROWSER_RETRY initial generation returned invalid TSX; retrying the same build request once.");
      await page.getByPlaceholder("Chiedi qualcosa oppure descrivi una modifica da applicare all'app…").fill(prompt);
      await page.getByRole("button", { name: "Invia", exact: true }).click();
      try {
        await page.locator('iframe[title="Isolated application preview"]').waitFor({ state: "attached", timeout: 180_000 });
      } catch {
        const retryAlerts = await page.locator('[role="alert"]').allTextContents().catch(() => []);
        const body = (await page.locator("body").innerText().catch(() => "")).slice(0, 3500);
        throw new Error("Copilot did not open the live preview after one retry. alerts=" + retryAlerts.join(" | ") + " body=" + body + " pageErrors=" + pageErrors.join(" | ") + " consoleErrors=" + consoleErrors.slice(-20).join(" | ") + " failedRequests=" + failedRequests.slice(-20).join(" | "));
      }
    } else {
      const body = (await page.locator("body").innerText().catch(() => "")).slice(0, 3500);
      throw new Error("Copilot did not open the live preview. url=" + page.url() + " alerts=" + alerts.join(" | ") + " body=" + body + " pageErrors=" + pageErrors.join(" | ") + " consoleErrors=" + consoleErrors.slice(-20).join(" | ") + " failedRequests=" + failedRequests.slice(-20).join(" | "));
    }
  }
  const preview = page.frameLocator('iframe[title="Isolated application preview"]');
  await preview.getByText("FRONTIER UI TEST", { exact: true }).waitFor({ state: "visible", timeout: 180_000 });
  await preview.getByRole("button", { name: "Incrementa", exact: true }).waitFor({ state: "visible", timeout: 60_000 });
  await preview.getByRole("button", { name: "Azzera", exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  const count = preview.getByText("0", { exact: true });
  await count.waitFor({ state: "visible", timeout: 30_000 });
  await preview.getByRole("button", { name: "Incrementa", exact: true }).click();
  await preview.getByText("1", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await preview.getByRole("button", { name: "Azzera", exact: true }).click();
  await preview.getByText("0", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });

  const followUpPrompt = "Modifica l'app esistente: aggiungi sotto al contatore un messaggio statico con il testo esatto \"FRONTIER FOLLOW-UP VERIFIED\". Mantieni il contatore, i pulsanti Incrementa e Azzera e il loro comportamento. Aggiorna il codice e l'anteprima senza creare un progetto nuovo.";
  const composer = page.getByPlaceholder("Chiedi qualcosa oppure descrivi una modifica da applicare all'app…");
  await composer.fill(followUpPrompt);
  await page.getByRole("button", { name: "Invia", exact: true }).click();
  await preview.getByText("FRONTIER FOLLOW-UP VERIFIED", { exact: true }).waitFor({ state: "visible", timeout: 180_000 });
  await preview.getByRole("button", { name: "Incrementa", exact: true }).click();
  await preview.getByText("1", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await preview.getByRole("button", { name: "Azzera", exact: true }).click();
  await preview.getByText("0", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });

  ensure(pageErrors.length === 0, "Browser reported uncaught page errors: " + pageErrors.join(" | "));
  const persisted = await api("/api/projects/" + projectId, { headers: { Cookie: sessionCookie } });
  ensure(typeof persisted.data.project?.currentCode === "string" && persisted.data.project.currentCode.length > 100,
    "Generated source was not persisted after the browser build");
  ensure(persisted.data.project.currentCode.includes("FRONTIER FOLLOW-UP VERIFIED"),
    "The follow-up Copilot change was not persisted in the project source");

  await page.reload({ waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.locator('button[aria-label="Project actions"]').waitFor({ state: "visible", timeout: 30_000 });
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await page.locator('iframe[title="Isolated application preview"]').waitFor({ state: "attached", timeout: 60_000 });
  const reloadedPreview = page.frameLocator('iframe[title="Isolated application preview"]');
  await reloadedPreview.getByText("FRONTIER FOLLOW-UP VERIFIED", { exact: true }).waitFor({ state: "visible", timeout: 60_000 });
  await reloadedPreview.getByRole("button", { name: "Incrementa", exact: true }).click();
  await reloadedPreview.getByText("1", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });
  await reloadedPreview.getByRole("button", { name: "Azzera", exact: true }).click();
  await reloadedPreview.getByText("0", { exact: true }).waitFor({ state: "visible", timeout: 10_000 });

  await page.getByRole("button", { name: "Ask AI", exact: false }).click();
  await page.getByRole("log").getByText("FRONTIER FOLLOW-UP VERIFIED", { exact: false }).waitFor({ state: "visible", timeout: 30_000 });
  const attachmentToken = "R2-PROOF-7319";
  await page.locator('input[type="file"]').setInputFiles({
    name: "frontier-browser-proof.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Codice di verifica allegato: " + attachmentToken, "utf8"),
  });
  await page.getByText("frontier-browser-proof.txt", { exact: true }).waitFor({ state: "visible", timeout: 30_000 });
  await page.getByPlaceholder("Chiedi qualcosa oppure descrivi una modifica da applicare all'app…")
    .fill("Leggi il file allegato e rispondi riportando esattamente il codice identificativo che contiene. Non modificare il progetto.");
  const copilotResponsePromise = page.waitForResponse((response) =>
    response.url().includes("/api/projects/" + projectId + "/copilot") && response.request().method() === "POST",
    { timeout: 120_000 },
  );
  await page.getByRole("button", { name: "Invia", exact: true }).click();
  const copilotResponse = await copilotResponsePromise;
  const copilotPayload = await copilotResponse.json().catch(async () => ({ raw: (await copilotResponse.text().catch(() => "")).slice(0, 1000) }));
  console.log("BROWSER_COPILOT_ATTACHMENT status=" + copilotResponse.status() + " payload=" + JSON.stringify(copilotPayload).slice(0, 1600));
  ensure(copilotResponse.ok(), "Copilot attachment request failed: HTTP " + copilotResponse.status() + " " + JSON.stringify(copilotPayload).slice(0, 1200));
  try {
    await page.getByText(attachmentToken, { exact: false }).waitFor({ state: "visible", timeout: 30_000 });
    await page.getByText("NVIDIA sta preparando una risposta…").waitFor({ state: "detached", timeout: 30_000 });
  } catch {
    const alerts = await page.locator('[role="alert"]').allTextContents().catch(() => []);
    const logText = (await page.getByRole("log").innerText().catch(() => "")).slice(-2500);
    throw new Error("Copilot returned HTTP 200 but the expected attachment answer was not rendered. alerts=" + alerts.join(" | ") + " log=" + logText);
  }

  let savedConversation;
  let savedModes = new Set();
  let savedHistory;
  for (let attempt = 0; attempt < 30; attempt++) {
    savedHistory = await api("/api/ai/conversations?projectId=" + encodeURIComponent(projectId) + "&probe=" + attempt, {
      headers: { Cookie: sessionCookie, "Cache-Control": "no-cache" },
    });
    if (Array.isArray(savedHistory.data.conversations) && savedHistory.data.conversations.length === 1) {
      savedConversation = savedHistory.data.conversations[0];
      savedModes = new Set(savedConversation.messages.map((message) => message.mode));
      if (savedModes.has("build") && savedModes.has("chat")) break;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  ensure(Array.isArray(savedHistory?.data.conversations) && savedHistory.data.conversations.length === 1,
    "Project-scoped Copilot conversation was not persisted as one thread");
  console.log("BROWSER_PROJECT_CONVERSATION modes=" + JSON.stringify([...savedModes]) +
    " messages=" + JSON.stringify((savedConversation?.messages || []).map(({ role, mode }) => ({ role, mode }))));
  const conversationWriteDiagnostics = await Promise.all(conversationWrites.map(async (response) => ({
    status: response.status(),
    body: (await response.text().catch(() => "")).slice(0, 1000),
  })));
  console.log("BROWSER_CONVERSATION_WRITES " + JSON.stringify(conversationWriteDiagnostics));
  ensure(savedModes.has("build") && savedModes.has("chat"),
    "Build and chat turns were not preserved in the same conversation");
  ensure(savedConversation.messages.some((message) => message.content.includes(attachmentToken)),
    "The assistant response to the uploaded attachment was not persisted");

  await page.reload({ waitUntil: "domcontentloaded", timeout: 60_000 });
  await page.locator('button[aria-label="Project actions"]').waitFor({ state: "visible", timeout: 30_000 });
  await page.getByRole("button", { name: "Ask AI", exact: false }).click();
  await page.getByRole("log").getByText("FRONTIER FOLLOW-UP VERIFIED", { exact: false }).waitFor({ state: "visible", timeout: 30_000 });
  await page.getByText(attachmentToken, { exact: false }).waitFor({ state: "visible", timeout: 30_000 });
  await page.getByRole("log").getByText("Leggi il file allegato", { exact: false }).waitFor({ state: "visible", timeout: 30_000 });

  console.log("PASS browser: build and chat turns persisted in one cloud conversation");
  console.log("PASS browser: same project conversation automatically restored after reload with build and chat turns");
  console.log("PASS browser: authenticated project editor loaded");
  console.log("PASS browser: Copilot build request populated editor and opened live preview");
  console.log("PASS browser: generated counter buttons increment and reset correctly");
  console.log("PASS browser: follow-up Copilot edit updated the existing app and live preview");
  console.log("PASS browser: counter behavior remained functional after the follow-up edit");
  console.log("PASS browser: generated source persisted in staging Neon");
  console.log("PASS browser: project reload restored the latest code and working preview");
  console.log("PASS browser: file attached through the UI, uploaded to R2, and read by Copilot");
  console.log("STAGING_BROWSER_UI_TEST=PASS");
} finally {
  if (browser) await browser.close().catch(() => undefined);
  if (userId) {
    await pool.query('DELETE FROM "User" WHERE id = $1', [userId]);
    console.log("PASS cleanup: disposable UI test account and dependent records deleted");
  }
  await pool.end();
}
