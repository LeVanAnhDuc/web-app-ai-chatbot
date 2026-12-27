-- CreateTable
CREATE TABLE "PageEdit" (
    "id" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "messageId" TEXT NOT NULL,
    "after" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PageEdit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "PageEdit_conversationId_messageId_idx" ON "PageEdit"("conversationId", "messageId");

-- AddForeignKey
ALTER TABLE "PageEdit" ADD CONSTRAINT "PageEdit_conversationId_messageId_fkey" FOREIGN KEY ("conversationId", "messageId") REFERENCES "Message"("conversationId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
