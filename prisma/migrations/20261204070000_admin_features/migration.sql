ALTER TYPE "PaymentStatus" ADD VALUE 'REFUNDED';

ALTER TABLE "User"
ADD COLUMN "avatarUrl" TEXT;

ALTER TABLE "Payment"
ADD COLUMN "refundReason" TEXT,
ADD COLUMN "refundReference" TEXT,
ADD COLUMN "refundedById" INTEGER,
ADD COLUMN "refundedAt" TIMESTAMP(3);

ALTER TABLE "Payment"
ADD CONSTRAINT "Payment_refundedById_fkey"
FOREIGN KEY ("refundedById") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "FinanceSetting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "commissionRateBps" INTEGER NOT NULL DEFAULT 2000,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FinanceSetting_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "FinanceSetting_singleton_check" CHECK ("id" = 1),
    CONSTRAINT "FinanceSetting_commissionRateBps_check" CHECK ("commissionRateBps" BETWEEN 0 AND 10000)
);

CREATE TABLE "AuditLog" (
    "id" SERIAL NOT NULL,
    "actorId" INTEGER,
    "action" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" INTEGER,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "AuditLog"
ADD CONSTRAINT "AuditLog_actorId_fkey"
FOREIGN KEY ("actorId") REFERENCES "User"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "AuditLog_createdAt_idx" ON "AuditLog"("createdAt");
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");
CREATE INDEX "AuditLog_entityType_entityId_createdAt_idx" ON "AuditLog"("entityType", "entityId", "createdAt");
