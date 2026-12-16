# API reference

All endpoints are same-origin. Except for authentication, provider capability discovery, and the static manifest, endpoints require the `frontier_session` cookie created by login or registration. Mutating browser requests are checked against the configured application origin. JSON errors use `{ "error": "..." }`; validation failures may include Zod issue details.

## Authentication

| Method | Path | Request | Result |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | `{ "email": "user@example.com", "password": "12+ characters" }` | Creates a `USER`, starts a session, returns the safe user fields (`201`). |
| `POST` | `/api/auth/login` | Same credentials shape | Starts a session; invalid credentials return `401`. |
| `POST` | `/api/auth/logout` | No body | Revokes the current database session and clears its cookie. |
| `GET` | `/api/auth/me` | — | Returns the current safe user fields. |

Sessions use random opaque tokens; only a SHA-256 digest is stored in PostgreSQL. The cookie is `HttpOnly`, `SameSite=Lax`, path `/`, and `Secure` in production.

## Projects and requirements

| Method | Path | Request | Result |
| --- | --- | --- | --- |
| `GET` | `/api/projects` | — | Lists the current user's projects and requirement/checkpoint counts. |
| `POST` | `/api/projects` | `{ "name": "...", "description": "..." }` | Creates a project with an editable starter component (`201`). |
| `GET` | `/api/projects/:projectId` | — | Gets a project, its requirements, and checkpoint metadata. |
| `PATCH` | `/api/projects/:projectId` | `{ "name"?: "...", "description"?: "..." }` | Updates project metadata. |
| `DELETE` | `/api/projects/:projectId` | — | Deletes the project and cascading related records. |
| `POST` | `/api/projects/:projectId/requirements` | `{ "title": "...", "details"?: "..." }` | Creates a requirement (`201`). |
| `PATCH` | `/api/requirements/:requirementId` | `{ "title"?: "...", "details"?: "...", "completed"?: boolean }` | Updates a requirement. |
| `DELETE` | `/api/requirements/:requirementId` | — | Deletes a requirement. |

Users can access only their own projects; the `ADMIN` role can access all projects. Resource lookups return `404` when the record is missing or belongs to another user.

## Editor and AI

| Method | Path | Request | Result |
| --- | --- | --- | --- |
| `PATCH` | `/api/projects/:projectId/code` | `{ "code": "...", "label"?: "..." }` | Atomically updates current code and creates a checkpoint. |
| `POST` | `/api/checkpoints/:checkpointId/restore` | — | Restores a checkpoint and creates a new restore checkpoint. |
| `GET` | `/api/ai/providers` | — | Returns provider identifiers and availability booleans, never secrets. Ollama availability checks the local server; cloud providers report whether their server-side key is configured. |
| `POST` | `/api/projects/:projectId/ai` | `{ "instruction": "...", "provider"?: "ollama" \| "openai" \| "anthropic" \| "nvidia", "currentCode"?: "...", "history"?: [...], "attachments"?: [...] }` | Calls the selected provider with the supplied editor source, prior chat, and private attachments, compiles the returned TSX, and creates a checkpoint only after a successful compile. Up to two repair attempts are made for compile errors; an unrepairable result returns `422`. Unavailable/unconfigured provider returns `503`. |
| `POST` | `/api/projects/:projectId/ai/chat` | `{ "messages": [{ "role": "user" \| "assistant", "content": "..." }], "attachments"?: [...] }` | Calls NVIDIA general chat without modifying project code. The latest message must be from the user; private attachments are checked against project access before reading. The workspace chat can also invoke the current user's connected, registered read-only plugin actions. |
| `POST` | `/api/projects/:projectId/ai/image` | `{ "prompt": "..." }` | Generates a JPEG with the configured NVIDIA NIM image model and returns it as a data URL. Requires the NVIDIA key and access to the selected image model. |
| `POST` | `/api/projects/:projectId/ai/files` | JSON `{ "operation": "init", "pathname": "chat/:projectId/...", "contentType": "...", "size": n }`; raw body with `?operation=single&pathname=...&size=n` for files up to 64 MiB; raw body with `?operation=part&pathname=...&uploadId=...&partNumber=n&size=...` for multipart parts; JSON `{ "operation": "complete", "pathname": "...", "uploadId": "...", "parts": [...] }` or `{ "operation": "abort", ... }` | Authenticates project ownership and stores private attachments in Cloudflare R2 using the `FRONTIER_FILES` binding. Multipart uploads use 64 MiB parts; application upload cap is 600 GiB. |
| `DELETE` | `/api/projects/:projectId/ai/files` | `{ "pathname": "...", "name": "..." }` | Deletes an authenticated project's private chat attachment. |
| `POST` | `/api/projects/:projectId/preview` | `{ "code": "TSX source" }` | Authenticated esbuild compilation for the isolated preview. Rejects non-React package imports. |

The AI call returns code as content; review it before exporting. Cloud provider credentials remain server-side. NVIDIA uses the NVIDIA NIM chat-completions API with `NVIDIA_API_KEY`; text, vision, and image models are configurable with `NVIDIA_MODEL`, `NVIDIA_CHAT_MODEL`, `NVIDIA_VISION_MODEL`, and `NVIDIA_IMAGE_MODEL`. Ollama uses `OLLAMA_BASE_URL` and `OLLAMA_MODEL` and does not require an API key. The editor automatically builds the isolated preview after a successful app generation.

Chat attachments are stored in the private Cloudflare R2 bucket through the Worker's `FRONTIER_FILES` binding; the bucket is not exposed through a public URL. Upload and delete routes verify the session and project ownership. Multipart uploads are used above 64 MiB, with 64 MiB parts and a 600 GiB application cap. Text/code, PDFs, and JPEG/PNG/WebP are parsed or sent to the model; images over 4 MiB each or 8 MiB total, and unsupported formats, are stored but not interpreted.

## Unified Copilot and conversation history

| Method | Path | Request | Result |
| --- | --- | --- | --- |
| `POST` | `/api/ai/copilot` | `{ "message": "...", "conversationId"?: "UUID", "model"?: "...", "chatModel"?: "...", "visionModel"?: "...", "attachments"?: [...] }` | Routes a single composer request to standalone chat or app building. Explicit Italian/English intent patterns are used first; ambiguous requests are classified by NVIDIA. Chat replies persist without creating a project. Build requests create a project, invoke the validated builder, link the conversation to the project, and return `projectId` for opening the editor/preview workspace. A failed build removes the newly created project and copied attachments. |
| `GET` | `/api/ai/conversations` | Optional `?projectId=...` | Lists the authenticated user's standalone conversations or conversations belonging to the selected owned project, including message mode and attachment metadata. |
| `PUT` | `/api/ai/conversations` | `{ "id": "UUID", "title": "...", "projectId"?: "...", "messages": [...] }` | Saves/replaces up to 80 messages transactionally. Each message supports `mode: "chat" | "build"` and attachment metadata. Conversation ownership and project ownership are checked. |

## Plugins and connected services

All plugin routes require an authenticated session. Mutating requests also require same-origin checks.

| Method | Path | Request | Result |
| --- | --- | --- | --- |
| `GET` | `/api/plugins` | — | Returns the connector catalog, the current user's connection metadata, recent audit activity, and whether the server-side encryption key is configured. Credential ciphertext and plaintext tokens are never returned. |
| `POST` | `/api/plugins/connections` | `{ "provider": "github" | "dropbox" | "shopify" | "openapi", "token": "...", "shopDomain"?: "...", "customName"?: "...", "baseUrl"?: "https://...", "specJson"?: "..." }` | Validates the provider token or custom OpenAPI configuration, encrypts the credential with `PLUGIN_ENCRYPTION_KEY`, and stores a user-scoped connection. Rate limited. OpenAPI definitions accept OpenAPI 3.0/3.1 JSON and expose only 1–8 GET operations. |
| `DELETE` | `/api/plugins/connections/:connectionId` | — | Disconnects only a connection owned by the current user, records the audit event, and deletes the stored encrypted credential. |
| `POST` | `/api/plugins/actions` | `{ "connectionId": "...", "action": "...", "input": {} }` | Executes only an action registered for that user's connection, rate limited, and records success/error in the audit log. |

Built-in actions are read-only: GitHub `list_repositories`, `list_issues`, `read_file`; Dropbox `list_files`; Shopify `list_products`, `list_orders`. Both the standalone Copilot composer and the project workspace chat can use the current user's connected plugins. Custom OpenAPI connectors accept public HTTPS base URLs and execute only configured GET operations; redirects are rejected, requests time out, and response bodies are size-limited. They are not a universal browser agent and do not support arbitrary site automation or write operations. Use least-privilege tokens. `PLUGIN_ENCRYPTION_KEY` must be a 64-character hexadecimal string representing 32 random bytes and must remain stable to decrypt existing connections. Back it up securely; rotating it without re-encrypting stored credentials will make existing connections unusable.

## Exports

| Method | Path | Request | Result |
| --- | --- | --- | --- |
| `GET` | `/api/projects/:projectId/export` | — | Downloads an authenticated ZIP containing `App.tsx` and project/requirements README. |
| `POST` | `/api/projects/:projectId/github` | `{ "token": "...", "repository": "...", "isPrivate": true }` | Creates a GitHub repository and uploads `App.tsx`; returns its URL. The token is not persisted. |

GitHub publishing creates a new repository and requires a token authorized to create repositories and push contents. A source-upload error can include the URL of the repository that was successfully created.
