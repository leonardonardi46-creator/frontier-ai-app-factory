import "server-only";

export type OpenApiParameter = {
  name: string;
  in: "path" | "query";
  required: boolean;
  type: "string" | "number" | "integer" | "boolean";
  description: string;
};
export type OpenApiOperation = {
  id: string;
  operationId: string;
  path: string;
  summary: string;
  parameters: OpenApiParameter[];
};
export type OpenApiConfig = {
  name: string;
  baseUrl: string;
  operations: OpenApiOperation[];
};

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function validateBaseUrl(value: string) {
  if (value.length > 500 || value.includes("..")) throw new Error("URL API non valida.");
  const url = new URL(value);
  const host = url.hostname.toLowerCase();
  let decodedBasePath = url.pathname;
  try { decodedBasePath = decodeURIComponent(url.pathname); } catch { throw new Error("Percorso URL base non valido."); }
  if (decodedBasePath.includes("\\") || decodedBasePath.split("/").includes("..")) throw new Error("Il percorso URL base non è consentito.");
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash || (url.port && url.port !== "443")) {
    throw new Error("Il connettore personalizzato richiede un URL HTTPS pubblico sulla porta standard.");
  }
  if (!host.includes(".") || host.includes(":") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host)
    || ["localhost", ".localhost", ".local", ".internal", ".test", ".invalid", ".example", ".lan", ".home"].some((suffix) => host === suffix || host.endsWith(suffix))) {
    throw new Error("Gli host locali, IP diretti e domini riservati non sono consentiti.");
  }
  return url;
}
function normalizeOperation(path: string, operationId: string, summary: string, parameters: unknown[]): OpenApiOperation {
  let decodedPath = path;
  try { decodedPath = decodeURIComponent(path); } catch { throw new Error("Percorso OpenAPI non valido."); }
  if (!path.startsWith("/") || path.startsWith("//") || path.includes("..") || decodedPath.split("/").includes("..") || decodedPath.includes("\\") || path.includes("?") || path.includes("#") || path.length > 300) {
    throw new Error("Il percorso OpenAPI contiene un URL o un segmento non consentito.");
  }
  const id = operationId.toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/^([^a-z])/, "op_$1").slice(0, 32);
  if (!id) throw new Error("Ogni operazione GET deve avere operationId.");
  const normalized: OpenApiParameter[] = [];
  for (const raw of parameters) {
    const parameter = record(raw);
    if (parameter.$ref) throw new Error("I parametri OpenAPI con $ref non sono supportati: usa definizioni inline.");
    const name = typeof parameter.name === "string" ? parameter.name : "";
    const location = parameter.in;
    const schema = record(parameter.schema);
    if (schema.type !== undefined && !["string", "number", "integer", "boolean"].includes(String(schema.type))) throw new Error("Sono supportati solo parametri OpenAPI scalari.");
    const rawType = schema.type ?? parameter.type;
    if (rawType !== undefined && !["string", "number", "integer", "boolean"].includes(String(rawType))) throw new Error("Sono supportati solo parametri OpenAPI scalari.");
    const type = rawType === "number" || rawType === "integer" || rawType === "boolean" ? rawType : "string";
    if (!/^[A-Za-z][A-Za-z0-9_.-]{0,60}$/.test(name) || (location !== "path" && location !== "query")) {
      throw new Error("Sono supportati solo parametri path/query con nomi semplici.");
    }
    normalized.push({
      name,
      in: location,
      required: location === "path" || parameter.required === true,
      type,
      description: typeof parameter.description === "string" ? parameter.description.slice(0, 200) : "",
    });
  }
  if (normalized.length > 12 || new Set(normalized.map((item) => item.name + ":" + item.in)).size !== normalized.length) {
    throw new Error("Ogni operazione può avere al massimo 12 parametri distinti.");
  }
  for (const match of path.matchAll(/\{([^}]+)\}/g)) {
    if (!normalized.some((item) => item.in === "path" && item.name === match[1])) throw new Error("Manca un parametro path richiesto dalla rotta.");
  }
  return { id, operationId, path, summary: summary.slice(0, 180) || operationId, parameters: normalized };
}

export function parseOpenApiConfig(input: { name: string; baseUrl: string; specJson: string }): OpenApiConfig {
  const name = input.name.trim().slice(0, 80);
  if (!name || input.specJson.length > 150_000) throw new Error("Nome o specifica OpenAPI non validi (massimo 150 KB).");
  const base = validateBaseUrl(input.baseUrl.trim());
  let parsed: unknown;
  try { parsed = JSON.parse(input.specJson); } catch { throw new Error("La specifica deve essere JSON OpenAPI valido."); }
  const spec = record(parsed);
  if (typeof spec.openapi !== "string" || !/^3\.(0|1)\./.test(spec.openapi)) throw new Error("È supportato OpenAPI 3.0 e 3.1 in formato JSON.");
  const paths = record(spec.paths);
  const operations: OpenApiOperation[] = [];
  for (const [path, rawPathItem] of Object.entries(paths)) {
    const pathItem = record(rawPathItem);
    if (pathItem.$ref) throw new Error("I path OpenAPI con $ref non sono supportati.");
    const common = Array.isArray(pathItem.parameters) ? pathItem.parameters : [];
    const get = record(pathItem.get);
    if (!Object.keys(get).length) continue;
    const operationId = typeof get.operationId === "string" ? get.operationId : "";
    if (!operationId) throw new Error("Ogni operazione GET deve avere operationId.");
    const own = Array.isArray(get.parameters) ? get.parameters : [];
    operations.push(normalizeOperation(path, operationId, typeof get.summary === "string" ? get.summary : "", [...common, ...own]));
  }
  if (!operations.length || operations.length > 8) throw new Error("La specifica deve esporre da 1 a 8 operazioni GET.");
  if (new Set(operations.map((operation) => operation.id)).size !== operations.length) throw new Error("Gli operationId devono essere univoci.");
  return { name, baseUrl: base.toString().replace(/\/$/, ""), operations };
}

export function readStoredOpenApiConfig(value: unknown): OpenApiConfig {
  const raw = record(value);
  const base = validateBaseUrl(String(raw.baseUrl || ""));
  const name = typeof raw.name === "string" ? raw.name.slice(0, 80) : "";
  if (!name || !Array.isArray(raw.operations) || raw.operations.length < 1 || raw.operations.length > 8) throw new Error("Configurazione API personalizzata non valida.");
  const operations = raw.operations.map((item) => {
    const operation = record(item);
    const parameters = Array.isArray(operation.parameters) ? operation.parameters : [];
    return normalizeOperation(String(operation.path || ""), String(operation.operationId || ""), String(operation.summary || ""), parameters);
  });
  return { name, baseUrl: base.toString().replace(/\/$/, ""), operations };
}

export function openApiToolParameters(operation: OpenApiOperation): Record<string, unknown> {
  const properties: Record<string, unknown> = {};
  for (const parameter of operation.parameters) properties[parameter.name] = {
    type: parameter.type,
    description: parameter.name + " (" + parameter.in + ")",
  };
  return {
    type: "object",
    properties,
    required: operation.parameters.filter((parameter) => parameter.required).map((parameter) => parameter.name),
    additionalProperties: false,
  };
}

export async function executeOpenApiOperation(configValue: unknown, action: string, input: unknown, token: string) {
  const config = readStoredOpenApiConfig(configValue);
  const operation = config.operations.find((item) => item.id === action);
  if (!operation) throw new Error("Operazione API personalizzata non autorizzata.");
  const args = record(input);
  const allowed = new Set(operation.parameters.map((parameter) => parameter.name));
  if (Object.keys(args).some((key) => !allowed.has(key))) throw new Error("Sono stati inviati parametri non previsti.");
  let path = operation.path;
  const query = new URLSearchParams();
  for (const parameter of operation.parameters) {
    const value = args[parameter.name];
    if (value === undefined || value === null || value === "") {
      if (parameter.required) throw new Error("Parametro richiesto mancante: " + parameter.name);
      continue;
    }
    if (parameter.type === "string" && typeof value !== "string") throw new Error("Parametro testuale non valido: " + parameter.name);
    if (parameter.type === "boolean" && typeof value !== "boolean") throw new Error("Parametro booleano non valido: " + parameter.name);
    if ((parameter.type === "number" || parameter.type === "integer") && (typeof value !== "number" || !Number.isFinite(value) || (parameter.type === "integer" && !Number.isInteger(value)))) {
      throw new Error("Parametro numerico non valido: " + parameter.name);
    }
    const text = String(value);
    if (text.length > 1000) throw new Error("Parametro troppo lungo: " + parameter.name);
    if (parameter.in === "path") path = path.replace("{" + parameter.name + "}", encodeURIComponent(text));
    else query.set(parameter.name, text);
  }
  if (/\{[^}]+\}/.test(path)) throw new Error("Parametri path incompleti.");
  const base = new URL(config.baseUrl);
  const target = new URL(base.pathname.replace(/\/$/, "") + path, base.origin);
  for (const [key, value] of query) target.searchParams.set(key, value);
  if (target.origin !== base.origin || target.username || target.password) throw new Error("Destinazione API non consentita.");
  const response = await fetch(target.toString(), {
    method: "GET",
    headers: { Authorization: "Bearer " + token, Accept: "application/json" },
    redirect: "error",
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.text();
  if (!response.ok) throw new Error("API personalizzata ha risposto con HTTP " + response.status);
  if (body.length > 100_000) throw new Error("Risposta API troppo grande (massimo 100 KB).");
  if (!body) return {};
  try { return JSON.parse(body); } catch { return body.slice(0, 20_000); }
}