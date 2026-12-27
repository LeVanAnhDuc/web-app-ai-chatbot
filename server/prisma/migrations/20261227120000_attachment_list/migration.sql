-- CreateIndex
CREATE INDEX "Attachment_userId_createdAt_id_idx" ON "Attachment"("userId", "createdAt" DESC, "id" DESC);
