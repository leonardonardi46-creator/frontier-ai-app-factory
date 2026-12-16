import { NextResponse } from "next/server";
import { z } from "zod";
import { getCurrentUser, isSameOrigin } from "@/lib/auth";
import { getFrontierFilesBucket } from "@/lib/r2";
import { apiError, forbidden, readJson, unauthorized } from "@/lib/http";
import { enforceRateLimit } from "@/lib/rate-limit";

const MAX_UPLOAD_BYTES = 64 * 1024 * 1024;
const deleteSchema = z.object({ pathname: z.string().min(1).max(1024) }).strict();
function safeName(value: string) {
  return value.replace(/[^A-Za-z0-9._-]/g, "_").slice(-180) || "attachment";
}
function createUpload(stream: ReadableStream<Uint8Array>, size: number) {
  if (!Number.isSafeInteger(size) || size < 0 || size > MAX_UPLOAD_BYTES) throw new Error("File troppo grande (massimo 64 MiB).");
  const FixedLength = (globalThis as unknown as { FixedLengthStream: new (length: number) => { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> } }).FixedLengthStream;
  const fixed = new FixedLength(size);
  let received = 0;
  const limited = stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > size || received > MAX_UPLOAD_BYTES) throw new Error("Upload superiore alla dimensione dichiarata.");
      controller.enqueue(chunk);
    },
    flush() {
      if (received !== size) throw new Error("La dimensione del file non corrisponde a quella dichiarata.");
    },
  }));
  return { body: fixed.readable, pump: limited.pipeTo(fixed.writable) };
}
function ownedPath(pathname: string, userId: string) {
  return pathname.startsWith(`chat/${userId}/`) && pathname.length <= 1024 && !pathname.includes("..") && !pathname.includes("\\") && !pathname.startsWith("/");
}
export async function POST(request: Request) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const limited = await enforceRateLimit(request, "copilot-home-upload", 30, 600, user.id);
  if (limited) return limited;
  try {
    const url = new URL(request.url);
    const size = Number(url.searchParams.get("size"));
    const name = safeName(url.searchParams.get("name") || "attachment");
    const contentType = (request.headers.get("content-type") || "application/octet-stream").slice(0, 255);
    if (!request.body) return NextResponse.json({ error: "File vuoto." }, { status: 400 });
    const pathname = `chat/${user.id}/${crypto.randomUUID()}_${name}`;
    const upload = createUpload(request.body, size);
    await Promise.all([
      getFrontierFilesBucket().put(pathname, upload.body, { httpMetadata: { contentType } }),
      upload.pump,
    ]);
    return NextResponse.json({ pathname, name, size, contentType });
  } catch (error) {
    return apiError(error);
  }
}
export async function DELETE(request: Request) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  try {
    const input = deleteSchema.parse(await readJson(request));
    if (!ownedPath(input.pathname, user.id)) return forbidden();
    await getFrontierFilesBucket().delete(input.pathname);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return apiError(error);
  }
}