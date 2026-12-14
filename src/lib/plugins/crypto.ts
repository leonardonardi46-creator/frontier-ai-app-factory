import "server-only";
const encoder = new TextEncoder();
function keyBytes(secret = process.env.PLUGIN_ENCRYPTION_KEY) {
  if (!secret || !/^[a-fA-F0-9]{64}$/.test(secret)) throw new Error("PLUGIN_ENCRYPTION_KEY must be configured as 64 hexadecimal characters");
  return Uint8Array.from(secret.match(/.{2}/g)!, (byte) => Number.parseInt(byte, 16));
}
function encode(bytes: Uint8Array) { let value = ""; for (const byte of bytes) value += String.fromCharCode(byte); return btoa(value); }
function decode(value: string) { return Uint8Array.from(atob(value), (char) => char.charCodeAt(0)); }
export async function encryptPluginCredential(value: string, ownerId: string, secret?: string) {
  const key = await crypto.subtle.importKey("raw", keyBytes(secret), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: encoder.encode(ownerId) }, key, encoder.encode(value));
  return "v1." + encode(iv) + "." + encode(new Uint8Array(encrypted));
}
export async function decryptPluginCredential(value: string, ownerId: string, secret?: string) {
  const [version, iv, encrypted] = value.split(".");
  if (version !== "v1" || !iv || !encrypted) throw new Error("Unsupported encrypted credential format");
  const key = await crypto.subtle.importKey("raw", keyBytes(secret), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: decode(iv), additionalData: encoder.encode(ownerId) }, key, decode(encrypted));
  return new TextDecoder().decode(plain);
}