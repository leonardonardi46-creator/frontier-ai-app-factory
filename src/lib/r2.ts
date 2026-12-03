import "server-only";
import { getCloudflareContext } from "@opennextjs/cloudflare";

type R2ObjectBody = {
  size: number;
  httpMetadata?: { contentType?: string };
  body: ReadableStream<Uint8Array>;
};
type R2UploadedPart = { partNumber: number; etag: string };
type R2MultipartUpload = {
  uploadPart(partNumber: number, value: ReadableStream<Uint8Array> | ArrayBuffer): Promise<R2UploadedPart>;
  complete(parts: R2UploadedPart[]): Promise<unknown>;
  abort(): Promise<void>;
};
type R2Bucket = {
  get(key: string): Promise<R2ObjectBody | null>;
  put(key: string, value: ReadableStream<Uint8Array> | ArrayBuffer, options?: { httpMetadata?: { contentType?: string } }): Promise<unknown>;
  delete(key: string): Promise<void>;
  createMultipartUpload(key: string, options?: { httpMetadata?: { contentType?: string } }): Promise<{ uploadId: string }>;
  resumeMultipartUpload(key: string, uploadId: string): R2MultipartUpload;
};

export function getFrontierFilesBucket(): R2Bucket {
  const { env } = getCloudflareContext();
  const bucket = (env as unknown as { FRONTIER_FILES?: R2Bucket }).FRONTIER_FILES;
  if (!bucket) throw new Error("Cloudflare R2 binding FRONTIER_FILES is not configured");
  return bucket;
}

export type { R2ObjectBody, R2UploadedPart };
