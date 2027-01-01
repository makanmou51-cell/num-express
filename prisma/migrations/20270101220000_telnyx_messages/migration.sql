-- CreateTable
CREATE TABLE "TelnyxMessage" (
    "id" TEXT NOT NULL,
    "providerMessageId" TEXT NOT NULL,
    "toNumber" TEXT NOT NULL,
    "fromNumber" TEXT NOT NULL,
    "text" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TelnyxMessage_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "TelnyxMessage_providerMessageId_key" ON "TelnyxMessage"("providerMessageId");

-- CreateIndex
CREATE INDEX "TelnyxMessage_toNumber_receivedAt_idx" ON "TelnyxMessage"("toNumber", "receivedAt");
