-- CreateTable
CREATE TABLE "EmailActivation" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "providerEmailId" TEXT NOT NULL,
    "site" TEXT NOT NULL,
    "domain" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "priceXof" INTEGER NOT NULL,
    "costRaw" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'WAITING',
    "code" TEXT,
    "message" TEXT,
    "refunded" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailActivation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EmailActivation_providerEmailId_key" ON "EmailActivation"("providerEmailId");

-- CreateIndex
CREATE INDEX "EmailActivation_userId_idx" ON "EmailActivation"("userId");

-- CreateIndex
CREATE INDEX "EmailActivation_status_idx" ON "EmailActivation"("status");

-- AddForeignKey
ALTER TABLE "EmailActivation" ADD CONSTRAINT "EmailActivation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
