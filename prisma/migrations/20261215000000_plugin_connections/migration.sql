CREATE TABLE "PluginConnection" ("id" TEXT NOT NULL,"userId" TEXT NOT NULL,"provider" TEXT NOT NULL,"accountLabel" TEXT NOT NULL,"encryptedCredential" TEXT NOT NULL,"metadata" JSONB,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"updatedAt" TIMESTAMP(3) NOT NULL,CONSTRAINT "PluginConnection_pkey" PRIMARY KEY ("id"));
CREATE TABLE "PluginAuditLog" ("id" TEXT NOT NULL,"userId" TEXT NOT NULL,"provider" TEXT NOT NULL,"action" TEXT NOT NULL,"outcome" TEXT NOT NULL,"details" JSONB,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,CONSTRAINT "PluginAuditLog_pkey" PRIMARY KEY ("id"));
CREATE UNIQUE INDEX "PluginConnection_userId_provider_accountLabel_key" ON "PluginConnection"("userId","provider","accountLabel");
CREATE INDEX "PluginConnection_userId_updatedAt_idx" ON "PluginConnection"("userId","updatedAt");
CREATE INDEX "PluginAuditLog_userId_createdAt_idx" ON "PluginAuditLog"("userId","createdAt");
CREATE INDEX "PluginAuditLog_provider_createdAt_idx" ON "PluginAuditLog"("provider","createdAt");
ALTER TABLE "PluginConnection" ADD CONSTRAINT "PluginConnection_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PluginAuditLog" ADD CONSTRAINT "PluginAuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;