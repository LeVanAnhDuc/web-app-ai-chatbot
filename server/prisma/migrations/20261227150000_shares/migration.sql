-- CreateTable
CREATE TABLE "Share" (
    "id" UUID NOT NULL,
    "token" VARCHAR(43) NOT NULL,
    "userId" UUID NOT NULL,
    "conversationId" UUID NOT NULL,
    "pageKey" VARCHAR(1000) NOT NULL DEFAULT '',
    "pageMark" VARCHAR(40) NOT NULL DEFAULT '',
    "title" VARCHAR(200) NOT NULL,
    "files" BOOLEAN NOT NULL DEFAULT false,
    "content" JSONB NOT NULL,
    "sharedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Share_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Share_token_key" ON "Share"("token");

-- CreateIndex
CREATE INDEX "Share_userId_sharedAt_idx" ON "Share"("userId", "sharedAt" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Share_conversationId_pageKey_key" ON "Share"("conversationId", "pageKey");

-- AddForeignKey
ALTER TABLE "Share" ADD CONSTRAINT "Share_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Share" ADD CONSTRAINT "Share_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
