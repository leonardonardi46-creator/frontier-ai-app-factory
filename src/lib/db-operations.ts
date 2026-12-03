import { getD1Database } from "@/lib/d1";
import { getDb } from "@/lib/db";

export async function saveCodeWithCheckpoint(projectId: string, label: string, code: string) {
  const db = getDb();
  const d1 = getD1Database();
  if (d1) {
    const now = new Date().toISOString();
    await d1.batch([
      d1.prepare('UPDATE "Project" SET "currentCode" = ?, "updatedAt" = ? WHERE "id" = ?')
        .bind(code, now, projectId),
      d1.prepare('INSERT INTO "Checkpoint" ("id", "label", "code", "projectId", "createdAt") VALUES (?, ?, ?, ?, ?)')
        .bind(globalThis.crypto.randomUUID(), label, code, projectId, now),
    ]);
    return db.project.findUniqueOrThrow({ where: { id: projectId } });
  }

  return db.$transaction(async (transaction) => {
    const updated = await transaction.project.update({
      where: { id: projectId },
      data: { currentCode: code },
    });
    await transaction.checkpoint.create({ data: { projectId, label, code } });
    return updated;
  });
}

export async function restoreCheckpointWithSnapshots(checkpoint: {
  projectId: string;
  label: string;
  code: string;
}) {
  const db = getDb();
  const d1 = getD1Database();
  if (d1) {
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
    return;
  }

  await db.$transaction(async (transaction) => {
    const currentProject = await transaction.project.findUniqueOrThrow({
      where: { id: checkpoint.projectId },
      select: { currentCode: true },
    });
    await transaction.checkpoint.create({
      data: {
        projectId: checkpoint.projectId,
        label: `Before restoring: ${checkpoint.label}`,
        code: currentProject.currentCode,
      },
    });
    await transaction.project.update({
      where: { id: checkpoint.projectId },
      data: { currentCode: checkpoint.code },
    });
    await transaction.checkpoint.create({
      data: {
        projectId: checkpoint.projectId,
        label: `Restored: ${checkpoint.label}`,
        code: checkpoint.code,
      },
    });
  });
}
