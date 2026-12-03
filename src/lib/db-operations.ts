import { getD1Database } from "@/lib/d1";
import { getDb } from "@/lib/db";

function requireD1() {
  const d1 = getD1Database();
  if (!d1) throw new Error("Cloudflare D1 binding DB is unavailable");
  return d1;
}

export async function saveCodeWithCheckpoint(projectId: string, label: string, code: string) {
  const db = getDb();
  const d1 = requireD1();
  const now = new Date().toISOString();
  await d1.batch([
    d1.prepare('UPDATE "Project" SET "currentCode" = ?, "updatedAt" = ? WHERE "id" = ?')
      .bind(code, now, projectId),
    d1.prepare('INSERT INTO "Checkpoint" ("id", "label", "code", "projectId", "createdAt") VALUES (?, ?, ?, ?, ?)')
      .bind(globalThis.crypto.randomUUID(), label, code, projectId, now),
  ]);
  return db.project.findUniqueOrThrow({ where: { id: projectId } });
}

export async function restoreCheckpointWithSnapshots(checkpoint: {
  projectId: string;
  label: string;
  code: string;
}) {
  const d1 = requireD1();
  const now = new Date().toISOString();
  await d1.batch([
    d1.prepare(
      'INSERT INTO "Checkpoint" ("id", "label", "code", "projectId", "createdAt") SELECT ?, ?, "currentCode", ?, ? FROM "Project" WHERE "id" = ?',
    ).bind(
      globalThis.crypto.randomUUID(),
      `Before restoring: ${checkpoint.label}`,
      checkpoint.projectId,
      now,
      checkpoint.projectId,
    ),
    d1.prepare('UPDATE "Project" SET "currentCode" = ?, "updatedAt" = ? WHERE "id" = ?')
      .bind(checkpoint.code, now, checkpoint.projectId),
    d1.prepare('INSERT INTO "Checkpoint" ("id", "label", "code", "projectId", "createdAt") VALUES (?, ?, ?, ?, ?)')
      .bind(
        globalThis.crypto.randomUUID(),
        `Restored: ${checkpoint.label}`,
        checkpoint.code,
        checkpoint.projectId,
        now,
      ),
  ]);
}
