import { getDb } from "@/lib/db";

export async function saveCodeWithCheckpoint(projectId: string, label: string, code: string) {
  const db = getDb();
  return db.$transaction(async (tx) => {
    const project = await tx.project.update({
      where: { id: projectId },
      data: { currentCode: code },
    });
    await tx.checkpoint.create({
      data: { id: crypto.randomUUID(), label, code, projectId },
    });
    return project;
  });
}

export async function restoreCheckpointWithSnapshots(checkpoint: {
  projectId: string;
  label: string;
  code: string;
}) {
  const db = getDb();
  await db.$transaction(async (tx) => {
    const project = await tx.project.findUniqueOrThrow({
      where: { id: checkpoint.projectId },
      select: { currentCode: true },
    });
    await tx.checkpoint.create({
      data: {
        id: crypto.randomUUID(),
        label: `Before restoring: ${checkpoint.label}`,
        code: project.currentCode,
        projectId: checkpoint.projectId,
      },
    });
    await tx.project.update({
      where: { id: checkpoint.projectId },
      data: { currentCode: checkpoint.code },
    });
    await tx.checkpoint.create({
      data: {
        id: crypto.randomUUID(),
        label: `Restored: ${checkpoint.label}`,
        code: checkpoint.code,
        projectId: checkpoint.projectId,
      },
    });
  });
}
