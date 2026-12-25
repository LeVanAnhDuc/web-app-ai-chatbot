-- CreateEnum
CREATE TYPE "ToolRule" AS ENUM ('auto', 'ask', 'block');

-- AlterEnum
ALTER TYPE "MessageStatus" ADD VALUE 'waiting';

-- CreateTable
CREATE TABLE "PluginCredential" (
    "pluginId" UUID NOT NULL,
    "secret" TEXT NOT NULL,
    "connectedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PluginCredential_pkey" PRIMARY KEY ("pluginId")
);

-- CreateTable
CREATE TABLE "PluginAuthFlow" (
    "stateHash" VARCHAR(64) NOT NULL,
    "pluginId" UUID NOT NULL,
    "secret" TEXT NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "PluginAuthFlow_pkey" PRIMARY KEY ("stateHash")
);

-- CreateTable
CREATE TABLE "PluginToolRule" (
    "pluginId" UUID NOT NULL,
    "toolName" TEXT NOT NULL,
    "rule" "ToolRule" NOT NULL,
    "fingerprint" TEXT NOT NULL,

    CONSTRAINT "PluginToolRule_pkey" PRIMARY KEY ("pluginId","toolName")
);

-- CreateIndex
CREATE INDEX "PluginAuthFlow_pluginId_idx" ON "PluginAuthFlow"("pluginId");

-- AddForeignKey
ALTER TABLE "PluginCredential" ADD CONSTRAINT "PluginCredential_pluginId_fkey" FOREIGN KEY ("pluginId") REFERENCES "UserPlugin"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PluginAuthFlow" ADD CONSTRAINT "PluginAuthFlow_pluginId_fkey" FOREIGN KEY ("pluginId") REFERENCES "UserPlugin"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PluginToolRule" ADD CONSTRAINT "PluginToolRule_pluginId_fkey" FOREIGN KEY ("pluginId") REFERENCES "UserPlugin"("id") ON DELETE CASCADE ON UPDATE CASCADE;
