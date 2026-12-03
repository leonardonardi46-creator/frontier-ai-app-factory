import { randomUUID } from "node:crypto";
import JSZip from "jszip";

const origin = process.env.TEST_BASE_URL ? new URL(process.env.TEST_BASE_URL).origin : null;
if (!origin) throw new Error("TEST_BASE_URL must point to a running Cloudflare workerd test instance");

const ensure = (condition, message) => {
  if (!condition) throw new Error(message);
};

function headers(cookie) {
  return {
    "Content-Type": "application/json",
    Origin: origin,
    ...(cookie ? { Cookie: cookie } : {}),
  };
}

async function json(response) {
  return response.json();
}

const emails = [`integration-${randomUUID()}@example.test`, `integration-${randomUUID()}@example.test`];
const password = "integration-test-password-2026";

const manifestResponse = await fetch(`${origin}/manifest.webmanifest`);
  const manifest = await json(manifestResponse);
  ensure(manifest.display === "standalone" && manifest.icons.some((icon) => icon.sizes === "192x192"), "PWA manifest is incomplete");
  const iconResponse = await fetch(`${origin}/icon-192.png`);
  ensure(iconResponse.ok && iconResponse.headers.get("content-type")?.includes("image/png"), "PWA icon is unavailable");

  const previewRuntime = await fetch(`${origin}/frontier-preview-runtime.js`);
  const previewRuntimeText = await previewRuntime.text();
  ensure(previewRuntime.ok && previewRuntimeText.length > 1000, "browser preview runtime asset is unavailable or incomplete");
  ensure(previewRuntimeText.includes("createRoot"), "browser preview runtime does not expose ReactDOM.createRoot");
  ensure(previewRuntimeText.includes("useState") && previewRuntimeText.includes("useEffect"), "browser preview runtime does not expose React hooks for generated applications");
  const esbuildWasm = await fetch(`${origin}/esbuild.wasm`);
  const esbuildWasmBytes = await esbuildWasm.arrayBuffer();
  ensure(esbuildWasm.ok && esbuildWasmBytes.byteLength > 100_000, "esbuild WebAssembly asset is unavailable or incomplete");

  const unauthenticated = await fetch(`${origin}/api/projects`);
  ensure(unauthenticated.status === 401, "projects must require authentication");

  const registered = await fetch(`${origin}/api/auth/register`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ email: emails[0], password }),
  });
  ensure(registered.status === 201, `registration failed: ${registered.status}`);
  const user = await json(registered);
  ensure(user.user.email === emails[0] && !("passwordHash" in user.user), "registration must return only safe user fields");
  const sessionCookie = registered.headers.getSetCookie()[0];
  const secureCookieExpected = new URL(origin).protocol === "https:";
  ensure(
    /httponly/i.test(sessionCookie) &&
      /samesite=lax/i.test(sessionCookie) &&
      (!secureCookieExpected || /secure/i.test(sessionCookie)),
    "session cookie is missing security attributes",
  );
  const cookie = sessionCookie.split(";")[0];
  ensure(Boolean(cookie), "registration must issue a session cookie");

  const concurrentChecks = await Promise.all(Array.from({ length: 12 }, async (_, index) => {
    const endpoint = index % 3 === 0 ? "/api/auth/me" : index % 3 === 1 ? "/api/projects" : "/api/ai/preferences";
    return fetch(`${origin}${endpoint}`, { headers: headers(cookie) });
  }));
  ensure(concurrentChecks.every((response) => response.ok), "concurrent authenticated requests lost their request-scoped PostgreSQL clients via Hyperdrive");

  const defaultPreferences = await fetch(`${origin}/api/ai/preferences`, { headers: headers(cookie) });
  ensure(defaultPreferences.ok, "PostgreSQL AI preferences read failed");
  const preferences = {
    models: { build: "nvidia/build-test", chat: "nvidia/chat-test", vision: "nvidia/vision-test", image: "nvidia/image-test" },
    pinnedModels: ["nvidia/build-test", "nvidia/chat-test"],
  };
  const savedPreferences = await fetch(`${origin}/api/ai/preferences`, {
    method: "PUT",
    headers: headers(cookie),
    body: JSON.stringify(preferences),
  });
  ensure(savedPreferences.ok, "PostgreSQL JSON preferences write failed");
  ensure(JSON.stringify((await json(savedPreferences)).preferences) === JSON.stringify(preferences), "PostgreSQL JSON preferences were not preserved");

  const created = await fetch(`${origin}/api/projects`, {
    method: "POST",
    headers: headers(cookie),
    body: JSON.stringify({ name: "Integration Project", description: "API smoke test" }),
  });
  ensure(created.status === 201, `project creation failed: ${created.status}`);
  const project = (await json(created)).project;

  const renamedProject = await fetch(`${origin}/api/projects/${project.id}`, {
    method: "PATCH",
    headers: headers(cookie),
    body: JSON.stringify({ name: "Integration Project Renamed" }),
  });
  ensure(renamedProject.ok && (await json(renamedProject)).project.name === "Integration Project Renamed", "project rename failed");
  const renamedProjectRead = await fetch(`${origin}/api/projects/${project.id}`, { headers: headers(cookie) });
  ensure((await json(renamedProjectRead)).project.name === "Integration Project Renamed", "renamed project name was not persisted");

  // This suite always runs against a disposable local Cloudflare workerd instance with PostgreSQL via Hyperdrive and R2 bindings.
  {
    const filesEndpoint = `${origin}/api/projects/${project.id}/ai/files`;
    const singlePath = `chat/${project.id}/${randomUUID()}-single.txt`;
    const singleBody = Buffer.from("FRONTIER R2 single upload integration test");
    const singleUpload = await fetch(`${filesEndpoint}?operation=single&pathname=${encodeURIComponent(singlePath)}&size=${singleBody.byteLength}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: cookie, "Content-Type": "text/plain" },
      body: singleBody,
    });
    const singleUploadError = singleUpload.ok ? "" : await singleUpload.clone().text();
    ensure(singleUpload.ok, `R2 single upload failed: ${singleUpload.status} ${singleUploadError}`);
    const singleDelete = await fetch(filesEndpoint, {
      method: "DELETE",
      headers: headers(cookie),
      body: JSON.stringify({ pathname: singlePath, name: "single.txt" }),
    });
    ensure(singleDelete.ok, "R2 single upload cleanup failed");
  
    const multipartPath = `chat/${project.id}/${randomUUID()}-multipart.bin`;
    const multipartInit = await fetch(filesEndpoint, {
      method: "POST",
      headers: headers(cookie),
      body: JSON.stringify({ operation: "init", pathname: multipartPath, contentType: "application/octet-stream", size: 65 * 1024 * 1024 }),
    });
    ensure(multipartInit.ok, `R2 multipart initialization failed: ${multipartInit.status}`);
    const { uploadId } = await json(multipartInit);
    ensure(typeof uploadId === "string" && uploadId.length > 0, "R2 multipart initialization returned no upload ID");
    const multipartPart = await fetch(`${filesEndpoint}?operation=part&pathname=${encodeURIComponent(multipartPath)}&uploadId=${encodeURIComponent(uploadId)}&partNumber=1&size=${65 * 1024 * 1024}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/octet-stream" },
      body: Buffer.alloc(64 * 1024 * 1024, 0x46),
    });
    ensure(multipartPart.ok, `R2 multipart part upload failed: ${multipartPart.status}`);
    const { part: firstPart } = await json(multipartPart);
    ensure(firstPart?.partNumber === 1 && typeof firstPart.etag === "string", "R2 multipart first-part metadata is invalid");
    const finalPart = await fetch(`${filesEndpoint}?operation=part&pathname=${encodeURIComponent(multipartPath)}&uploadId=${encodeURIComponent(uploadId)}&partNumber=2&size=${65 * 1024 * 1024}`, {
      method: "POST",
      headers: { Origin: origin, Cookie: cookie, "Content-Type": "application/octet-stream" },
      body: Buffer.alloc(1024 * 1024, 0x47),
    });
    ensure(finalPart.ok, `R2 multipart final part upload failed: ${finalPart.status}`);
    const { part: lastPart } = await json(finalPart);
    ensure(lastPart?.partNumber === 2 && typeof lastPart.etag === "string", "R2 multipart final-part metadata is invalid");
    const multipartComplete = await fetch(filesEndpoint, {
      method: "POST",
      headers: headers(cookie),
      body: JSON.stringify({ operation: "complete", pathname: multipartPath, uploadId, parts: [firstPart, lastPart] }),
    });
    ensure(multipartComplete.ok, `R2 multipart completion failed: ${multipartComplete.status}`);
    const multipartDelete = await fetch(filesEndpoint, {
      method: "DELETE",
      headers: headers(cookie),
      body: JSON.stringify({ pathname: multipartPath, name: "multipart.bin" }),
    });
    ensure(multipartDelete.ok, "R2 multipart upload cleanup failed");
  }


  const crossOrigin = await fetch(`${origin}/api/projects`, {
    method: "POST",
    headers: { ...headers(cookie), Origin: "https://attacker.invalid" },
    body: JSON.stringify({ name: "Cross-origin project" }),
  });
  ensure(crossOrigin.status === 403, "cross-origin state-changing requests must be rejected");

  const unavailableAI = await fetch(`${origin}/api/projects/${project.id}/ai`, {
    method: "POST",
    headers: headers(cookie),
    body: JSON.stringify({ instruction: "Create a component", provider: "openai" }),
  });
  ensure(unavailableAI.status === 503, "an unconfigured AI provider must fail explicitly");

  if (process.env.TEST_OLLAMA === "1") {
    const localAI = await fetch(`${origin}/api/projects/${project.id}/ai`, {
      method: "POST",
      headers: headers(cookie),
      body: JSON.stringify({
        provider: "ollama",
        instruction: "Create a minimal React component that renders a heading saying Local model works.",
      }),
    });
    ensure(localAI.ok, `local Ollama generation failed: ${localAI.status}`);
    const generated = await json(localAI);
    ensure(generated.provider === "ollama" && generated.code.trim().length > 0, "Ollama did not return generated code");
  }

  const projectRead = await fetch(`${origin}/api/projects/${project.id}`, { headers: headers(cookie) });
  ensure(projectRead.ok && (await json(projectRead)).project.name === "Integration Project Renamed", "project read after rename failed");
  const projectUpdate = await fetch(`${origin}/api/projects/${project.id}`, {
    method: "PATCH",
    headers: headers(cookie),
    body: JSON.stringify({ name: "Updated Integration Project" }),
  });
  ensure((await json(projectUpdate)).project.name === "Updated Integration Project", "project update failed");
  const projectList = await fetch(`${origin}/api/projects`, { headers: headers(cookie) });
  ensure((await json(projectList)).projects.some((item) => item.id === project.id), "project list did not include the new project");

  const otherRegistration = await fetch(`${origin}/api/auth/register`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ email: emails[1], password }),
  });
  ensure(otherRegistration.status === 201, "second user registration failed");
  const otherCookie = otherRegistration.headers.getSetCookie()[0]?.split(";")[0];
  const deniedProject = await fetch(`${origin}/api/projects/${project.id}`, { headers: headers(otherCookie) });
  ensure(deniedProject.status === 404, "users must not read another user's projects");
  await fetch(`${origin}/api/auth/logout`, { method: "POST", headers: headers(otherCookie) });

  const requirementResponse = await fetch(`${origin}/api/projects/${project.id}/requirements`, {
    method: "POST",
    headers: headers(cookie),
    body: JSON.stringify({ title: "Persist a real requirement" }),
  });
  ensure(requirementResponse.status === 201, "requirement creation failed");
  const requirement = (await json(requirementResponse)).requirement;

  const updateRequirement = await fetch(`${origin}/api/requirements/${requirement.id}`, {
    method: "PATCH",
    headers: headers(cookie),
    body: JSON.stringify({ completed: true }),
  });
  ensure((await json(updateRequirement)).requirement.completed, "requirement update was not persisted");

  const code = 'export default function App() { return <main><h1>Integration preview</h1></main>; }';
  const saved = await fetch(`${origin}/api/projects/${project.id}/code`, {
    method: "PATCH",
    headers: headers(cookie),
    body: JSON.stringify({ code, label: "Integration snapshot" }),
  });
  ensure(saved.ok, "code save/checkpoint failed");
  const laterCode = 'export default function App() { return <main>Later version</main>; }';
  const secondSave = await fetch(`${origin}/api/projects/${project.id}/code`, {
    method: "PATCH",
    headers: headers(cookie),
    body: JSON.stringify({ code: laterCode, label: "Later snapshot" }),
  });
  ensure(secondSave.ok, "second code save failed");

  const historyResponse = await fetch(`${origin}/api/projects/${project.id}`, { headers: headers(cookie) });
  const history = (await json(historyResponse)).project.checkpoints;
  const initialCheckpoint = history.find((item) => item.label === "Integration snapshot");
  ensure(Boolean(initialCheckpoint), "saved code checkpoint was not listed");
  const restored = await fetch(`${origin}/api/checkpoints/${initialCheckpoint.id}/restore`, {
    method: "POST",
    headers: headers(cookie),
  });
  ensure(restored.ok && (await json(restored)).code === code, "checkpoint restore failed");
  const restoredHistory = (await json(await fetch(`${origin}/api/projects/${project.id}`, { headers: headers(cookie) }))).project.checkpoints;
  ensure(restoredHistory.some((item) => item.label === "Before restoring: Integration snapshot"), "restore must preserve the replaced version");

  const preview = await fetch(`${origin}/api/projects/${project.id}/preview`, {
    method: "POST",
    headers: headers(cookie),
    body: JSON.stringify({ code }),
  });
  ensure(preview.ok && (await json(preview)).source === code, "preview source validation failed");
  const invalidPreview = await fetch(`${origin}/api/projects/${project.id}/preview`, {
    method: "POST",
    headers: headers(cookie),
    body: JSON.stringify({ code: 'import x from "not-allowed"; export default function App() { return <main />; }' }),
  });
  ensure(invalidPreview.status === 400, "preview validation must reject external imports");

  const archiveResponse = await fetch(`${origin}/api/projects/${project.id}/export`, { headers: headers(cookie) });
  ensure(archiveResponse.ok && archiveResponse.headers.get("content-type")?.includes("application/zip"), "ZIP export failed");
  const archive = await JSZip.loadAsync(await archiveResponse.arrayBuffer());
  ensure(Boolean(archive.file("App.tsx")) && Boolean(archive.file("README.md")), "ZIP is missing project files");
  ensure((await archive.file("App.tsx").async("string")).includes("Integration preview"), "ZIP does not contain the saved code");

  const deletedRequirement = await fetch(`${origin}/api/requirements/${requirement.id}`, {
    method: "DELETE",
    headers: headers(cookie),
  });
  ensure(deletedRequirement.ok, "requirement deletion failed");

  const deletedProject = await fetch(`${origin}/api/projects/${project.id}`, {
    method: "DELETE",
    headers: headers(cookie),
  });
  ensure(deletedProject.ok, "project deletion failed");
  const missingProject = await fetch(`${origin}/api/projects/${project.id}`, { headers: headers(cookie) });
  ensure(missingProject.status === 404, "deleted project should no longer be readable");

  const logout = await fetch(`${origin}/api/auth/logout`, { method: "POST", headers: headers(cookie) });
  ensure(logout.ok, "logout failed");
  const afterLogout = await fetch(`${origin}/api/auth/me`, { headers: headers(cookie) });
  ensure(afterLogout.status === 401, "logout must revoke the database session");

  const login = await fetch(`${origin}/api/auth/login`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ email: emails[0], password }),
  });
  ensure(login.ok && login.headers.getSetCookie().length > 0, "login must issue a new session");

  for (let attempt = 0; attempt < 9; attempt += 1) {
    const rejected = await fetch(`${origin}/api/auth/login`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ email: emails[0], password: "incorrect-password-2026" }),
    });
    ensure(rejected.status === 401, "login should reject invalid credentials before the rate limit is reached");
  }
  const throttledLogin = await fetch(`${origin}/api/auth/login`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify({ email: emails[0], password: "incorrect-password-2026" }),
  });
  ensure(throttledLogin.status === 429 && Number(throttledLogin.headers.get("retry-after")) > 0, "login rate limit must return HTTP 429 with Retry-After");

  console.log("Cloudflare workerd integration test passed: PostgreSQL/Hyperdrive auth/CSRF/RBAC, CRUD, R2 single/multipart uploads, checkpoints, preview, ZIP, login/logout.");

