-- CreateEnum
CREATE TYPE "PluginStatus" AS ENUM ('ready', 'needs_auth');

-- CreateTable
CREATE TABLE "UserPlugin" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "catalogId" VARCHAR(20),
    "name" VARCHAR(60) NOT NULL,
    "url" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "status" "PluginStatus" NOT NULL DEFAULT 'ready',
    "tools" JSONB NOT NULL,
    "toolsAt" TIMESTAMPTZ(3) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "UserPlugin_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConversationPluginOff" (
    "conversationId" UUID NOT NULL,
    "pluginId" UUID NOT NULL,

    CONSTRAINT "ConversationPluginOff_pkey" PRIMARY KEY ("conversationId","pluginId")
);

-- CreateIndex
CREATE UNIQUE INDEX "UserPlugin_userId_catalogId_key" ON "UserPlugin"("userId", "catalogId");

-- CreateIndex
CREATE UNIQUE INDEX "UserPlugin_userId_url_key" ON "UserPlugin"("userId", "url");

-- CreateIndex
CREATE INDEX "ConversationPluginOff_pluginId_idx" ON "ConversationPluginOff"("pluginId");

-- AddForeignKey
ALTER TABLE "UserPlugin" ADD CONSTRAINT "UserPlugin_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationPluginOff" ADD CONSTRAINT "ConversationPluginOff_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "Conversation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationPluginOff" ADD CONSTRAINT "ConversationPluginOff_pluginId_fkey" FOREIGN KEY ("pluginId") REFERENCES "UserPlugin"("id") ON DELETE CASCADE ON UPDATE CASCADE;
