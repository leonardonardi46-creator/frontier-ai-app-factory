import { getFrontierFilesBucket, type R2UploadedPart } from "@/lib/r2";
import { NextResponse } from "next/server";
import { getCurrentUser, hasRole, isSameOrigin } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { apiError, forbidden, readJson, unauthorized } from "@/lib/http";
import { attachmentReferenceSchema } from "@/lib/schemas";

type RouteContext = { params: Promise<{ projectId: string }> };
const SINGLE_UPLOAD_LIMIT = 64 * 1024 * 1024;
const MULTIPART_CHUNK_SIZE = 64 * 1024 * 1024;
const MAX_UPLOAD_SIZE = 600 * 1024 ** 3;
const MAX_PARTS = 10_000;

async function getOwnedProject(projectId: string, user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>) {
  return getDb().project.findFirst({
    where: { id: projectId, ...(hasRole(user.role, "ADMIN") ? {} : { userId: user.id }) },
    select: { id: true },
  });
}

function validPathname(pathname: string, projectId: string) {
  return pathname.startsWith(`chat/${projectId}/`)
    && pathname.length <= 1024
    && !pathname.includes("..")
    && !pathname.includes("\\")
    && !pathname.startsWith("/");
}

function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

function createFixedLengthUpload(stream: ReadableStream<Uint8Array>, expectedBytes: number, maximumBytes: number) {
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 0 || expectedBytes > maximumBytes) {
    throw new Error("Upload size is outside the permitted range");
  }
  let received = 0;
  const FixedLengthStreamConstructor = (globalThis as unknown as {
    FixedLengthStream: new (length: number) => {
      readable: ReadableStream<Uint8Array>;
      writable: WritableStream<Uint8Array>;
    };
  }).FixedLengthStream;
  const fixed = new FixedLengthStreamConstructor(expectedBytes);
  const limited = stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      received += chunk.byteLength;
      if (received > maximumBytes || received > expectedBytes) {
        throw new Error("Upload exceeds the declared size");
      }
      controller.enqueue(chunk);
    },
    flush() {
      if (received !== expectedBytes) {
        throw new Error("Upload does not match the declared size");
      }
    },
  }));
  return { body: fixed.readable, pump: limited.pipeTo(fixed.writable) };
}

export async function POST(request: Request, { params }: RouteContext) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  const { projectId } = await params;
  if (!(await getOwnedProject(projectId, user))) {
    return NextResponse.json({ error: "Project not found" }, { status: 404 });
  }

  try {
    const url = new URL(request.url);
    const operation = url.searchParams.get("operation");
    const bucket = getFrontierFilesBucket();

    if (operation === "single") {
      const pathname = url.searchParams.get("pathname") || "";
      const size = Number(url.searchParams.get("size"));
      if (!validPathname(pathname, projectId)) return forbidden();
      if (!Number.isSafeInteger(size) || size < 0 || size > MAX_UPLOAD_SIZE || size > SINGLE_UPLOAD_LIMIT) return jsonError("File exceeds the upload limit", 413);
      const contentType = request.headers.get("content-type") || "application/octet-stream";
      if (!request.body) return jsonError("Upload body is empty");
      const upload = createFixedLengthUpload(request.body, size, SINGLE_UPLOAD_LIMIT);
      await Promise.all([
        bucket.put(pathname, upload.body, { httpMetadata: { contentType } }),
        upload.pump,
      ]);
      return NextResponse.json({ pathname });
    }

    if (operation === "part") {
      const pathname = url.searchParams.get("pathname") || "";
      const uploadId = url.searchParams.get("uploadId") || "";
      const totalSize = Number(url.searchParams.get("size"));
      const partNumber = Number(url.searchParams.get("partNumber"));
      if (!validPathname(pathname, projectId) || !uploadId || !Number.isSafeInteger(totalSize) || totalSize <= SINGLE_UPLOAD_LIMIT || totalSize > MAX_UPLOAD_SIZE || Math.ceil(totalSize / MULTIPART_CHUNK_SIZE) > MAX_PARTS || !Number.isInteger(partNumber) || partNumber < 1 || partNumber > MAX_PARTS || partNumber > Math.ceil(totalSize / MULTIPART_CHUNK_SIZE)) {
        return jsonError("Invalid multipart upload part");
      }
      if (!request.body) return jsonError("Upload part body is empty");
      const partCount = Math.ceil(totalSize / MULTIPART_CHUNK_SIZE);
      const expectedPartSize = partNumber < partCount
        ? MULTIPART_CHUNK_SIZE
        : totalSize - MULTIPART_CHUNK_SIZE * (partCount - 1);
      const upload = createFixedLengthUpload(request.body, expectedPartSize, MULTIPART_CHUNK_SIZE);
      const [part] = await Promise.all([
        bucket.resumeMultipartUpload(pathname, uploadId).uploadPart(partNumber, upload.body),
        upload.pump,
      ]);
      return NextResponse.json({ part });
    }

    const body = await readJson(request) as {
      operation?: string;
      pathname?: string;
      contentType?: string;
      size?: number;
      uploadId?: string;
      parts?: R2UploadedPart[];
    };
    const pathname = body.pathname || "";
    if (!validPathname(pathname, projectId)) return forbidden();

    if (body.operation === "init") {
      if (!Number.isSafeInteger(body.size) || (body.size ?? 0) <= SINGLE_UPLOAD_LIMIT || (body.size ?? 0) > MAX_UPLOAD_SIZE || Math.ceil((body.size ?? 0) / MULTIPART_CHUNK_SIZE) > MAX_PARTS) return jsonError("File exceeds the multipart upload limit", 413);
      const contentType = body.contentType || "application/octet-stream";
      const upload = await bucket.createMultipartUpload(pathname, {
        httpMetadata: { contentType },
      });
      return NextResponse.json({ uploadId: upload.uploadId });
    }

    if (body.operation === "complete") {
      if (!body.uploadId || !Array.isArray(body.parts) || body.parts.length < 1 || body.parts.length > MAX_PARTS) {
        return jsonError("Invalid multipart completion request");
      }
      const parts = body.parts
        .filter((part) => Number.isInteger(part.partNumber) && part.partNumber >= 1 && part.partNumber <= MAX_PARTS && typeof part.etag === "string")
        .sort((a, b) => a.partNumber - b.partNumber);
      if (parts.length !== body.parts.length || new Set(parts.map((part) => part.partNumber)).size !== parts.length) {
        return jsonError("Invalid multipart part list");
      }
      await bucket.resumeMultipartUpload(pathname, body.uploadId).complete(parts);
      return NextResponse.json({ pathname });
    }

    if (body.operation === "abort") {
      if (!body.uploadId) return jsonError("Missing multipart upload ID");
      await bucket.resumeMultipartUpload(pathname, body.uploadId).abort();
      return NextResponse.json({ aborted: true });
    }

    return jsonError("Unknown upload operation");
  } catch (error) {
    return apiError(error);
  }
}

export async function DELETE(request: Request, { params }: RouteContext) {
  if (!isSameOrigin(request)) return forbidden();
  const user = await getCurrentUser();
  if (!user) return unauthorized();
  try {
    const { projectId } = await params;
    if (!(await getOwnedProject(projectId, user))) {
      return NextResponse.json({ error: "Project not found" }, { status: 404 });
    }
    const attachment = attachmentReferenceSchema.parse(await readJson(request));
    if (!validPathname(attachment.pathname, projectId)) return forbidden();
    await getFrontierFilesBucket().delete(attachment.pathname);
    return NextResponse.json({ deleted: true });
  } catch (error) {
    return apiError(error);
  }
}
