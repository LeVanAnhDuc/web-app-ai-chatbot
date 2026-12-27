-- CreateEnum
CREATE TYPE "AttachmentKind" AS ENUM ('image', 'file');

-- CreateTable
CREATE TABLE "Attachment" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "conversationId" UUID,
    "messageId" TEXT,
    "name" VARCHAR(200) NOT NULL,
    "kind" "AttachmentKind" NOT NULL,
    "size" INTEGER NOT NULL,
    "stored" INTEGER NOT NULL,
    "mediaType" VARCHAR(50),
    "content" BYTEA,
    "text" TEXT,
    "cut" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Attachment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Attachment_userId_messageId_idx" ON "Attachment"("userId", "messageId");

-- CreateIndex
CREATE INDEX "Attachment_conversationId_messageId_idx" ON "Attachment"("conversationId", "messageId");

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Attachment" ADD CONSTRAINT "Attachment_conversationId_messageId_fkey" FOREIGN KEY ("conversationId", "messageId") REFERENCES "Message"("conversationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
