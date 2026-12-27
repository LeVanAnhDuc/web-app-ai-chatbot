-- CreateEnum
CREATE TYPE "FileAuthor" AS ENUM ('user', 'ai');

-- AlterTable
ALTER TABLE "Attachment" ADD COLUMN     "author" "FileAuthor" NOT NULL DEFAULT 'user',
ADD COLUMN     "rootId" UUID,
ADD COLUMN     "version" INTEGER NOT NULL DEFAULT 1;

-- CreateIndex
CREATE UNIQUE INDEX "Attachment_rootId_version_key" ON "Attachment"("rootId", "version");

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_rootId_fkey" FOREIGN KEY ("rootId") REFERENCES "Attachment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
