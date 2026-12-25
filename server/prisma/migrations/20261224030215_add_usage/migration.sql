-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('user', 'admin');

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "role" "UserRole" NOT NULL DEFAULT 'user';

-- CreateTable
CREATE TABLE "UsageDaily" (
    "userId" UUID NOT NULL,
    "modelId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "inputTokens" BIGINT NOT NULL DEFAULT 0,
    "outputTokens" BIGINT NOT NULL DEFAULT 0,
    "turns" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "UsageDaily_pkey" PRIMARY KEY ("userId","day","modelId")
);

-- CreateTable
CREATE TABLE "ModelLimit" (
    "modelId" TEXT NOT NULL,
    "dailyTokens" INTEGER NOT NULL,

    CONSTRAINT "ModelLimit_pkey" PRIMARY KEY ("modelId")
);

-- CreateTable
CREATE TABLE "UserModelLimit" (
    "userId" UUID NOT NULL,
    "modelId" TEXT NOT NULL,
    "dailyTokens" INTEGER NOT NULL,

    CONSTRAINT "UserModelLimit_pkey" PRIMARY KEY ("userId","modelId")
);

-- CreateTable
CREATE TABLE "ProviderUsageDaily" (
    "modelId" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "requests" INTEGER NOT NULL DEFAULT 0,
    "tokens" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "ProviderUsageDaily_pkey" PRIMARY KEY ("modelId","day")
);

-- CreateTable
CREATE TABLE "ProviderLimit" (
    "modelId" TEXT NOT NULL,
    "requestsPerDay" INTEGER,
    "tokensPerDay" INTEGER,

    CONSTRAINT "ProviderLimit_pkey" PRIMARY KEY ("modelId")
);

-- CreateIndex
CREATE INDEX "User_email_idx" ON "User" USING GIN ("email" gin_trgm_ops);

-- AddForeignKey
ALTER TABLE "UsageDaily" ADD CONSTRAINT "UsageDaily_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "UserModelLimit" ADD CONSTRAINT "UserModelLimit_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
