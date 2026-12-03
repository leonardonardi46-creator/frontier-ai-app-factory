ALTER TABLE "CopilotMessage"
  ADD COLUMN "mode" TEXT NOT NULL DEFAULT 'chat',
  ADD COLUMN "attachments" JSONB;
