ALTER TABLE "CopilotConversation" ADD COLUMN "projectId" TEXT;

ALTER TABLE "CopilotConversation"
ADD CONSTRAINT "CopilotConversation_projectId_fkey"
FOREIGN KEY ("projectId") REFERENCES "Project"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "CopilotConversation_projectId_updatedAt_idx"
ON "CopilotConversation"("projectId", "updatedAt");
