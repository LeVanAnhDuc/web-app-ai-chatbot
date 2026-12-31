-- CreateTable
CREATE TABLE "DisabledModel" (
    "modelId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DisabledModel_pkey" PRIMARY KEY ("modelId")
);
