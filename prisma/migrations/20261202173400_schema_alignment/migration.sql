-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('SHAM_CASH');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'VERIFIED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ExpenseStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "SettlementStatus" AS ENUM ('PENDING', 'PAID');

-- CreateEnum
CREATE TYPE "ExperienceLevel" AS ENUM ('JUST_STARTING', 'SOME_EXPERIENCE', 'EXPERIENCED');

-- CreateEnum
CREATE TYPE "SupportTopic" AS ENUM ('BOOKING', 'PAYMENT', 'ACCOUNT', 'OTHER');

-- CreateEnum
CREATE TYPE "SupportStatus" AS ENUM ('OPEN', 'ANSWERED', 'CLOSED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "TaskStatus" ADD VALUE 'PENDING_CLIENT_REVIEW';
ALTER TYPE "TaskStatus" ADD VALUE 'AWAITING_PAYMENT';

-- AlterEnum
BEGIN;
CREATE TYPE "TransactionType_new" AS ENUM ('EARNING', 'EXPENSE', 'COMMISSION', 'PAYOUT', 'REFUND', 'ADJUSTMENT');
ALTER TABLE "Transaction" ALTER COLUMN "type" TYPE "TransactionType_new" USING (
    CASE "type"::text
        WHEN 'TOPUP' THEN 'ADJUSTMENT'
        WHEN 'PAYMENT' THEN 'EXPENSE'
        ELSE "type"::text
    END
)::"TransactionType_new";
ALTER TYPE "TransactionType" RENAME TO "TransactionType_old";
ALTER TYPE "TransactionType_new" RENAME TO "TransactionType";
DROP TYPE "TransactionType_old";
COMMIT;

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "NotificationType" ADD VALUE 'PAYMENT';
ALTER TYPE "NotificationType" ADD VALUE 'SUPPORT';

-- AlterTable
ALTER TABLE "User"
ADD COLUMN "firstName" TEXT,
ADD COLUMN "lastName" TEXT,
ADD COLUMN "preferredLanguage" TEXT NOT NULL DEFAULT 'en';

UPDATE "User"
SET
    "firstName" = COALESCE(NULLIF(split_part(btrim("fullName"), ' ', 1), ''), 'User'),
    "lastName" = COALESCE(
        NULLIF(btrim(substr(btrim("fullName"), length(split_part(btrim("fullName"), ' ', 1)) + 1)), ''),
        ''
    );

ALTER TABLE "User"
ALTER COLUMN "firstName" SET NOT NULL,
ALTER COLUMN "lastName" SET NOT NULL,
DROP COLUMN "fullName";

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "settlementId" INTEGER;

-- AlterTable
ALTER TABLE "AssistantProfile"
ADD COLUMN "dateOfBirth" TIMESTAMP(3),
ADD COLUMN "experienceLevel" "ExperienceLevel",
ADD COLUMN "extraServices" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "workArea" TEXT;

UPDATE "AssistantProfile"
SET "experienceLevel" = CASE
    WHEN "experienceYears" <= 1 THEN 'JUST_STARTING'::"ExperienceLevel"
    WHEN "experienceYears" <= 5 THEN 'SOME_EXPERIENCE'::"ExperienceLevel"
    ELSE 'EXPERIENCED'::"ExperienceLevel"
END
WHERE "experienceYears" IS NOT NULL;

ALTER TABLE "AssistantProfile" DROP COLUMN "experienceYears";

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "completedAt" TIMESTAMP(3),
ADD COLUMN     "estimatedBudget" INTEGER,
ADD COLUMN     "expensesTotal" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pickupAddress" TEXT,
ADD COLUMN     "preferredStore" TEXT,
ADD COLUMN     "purchasesTotal" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "sendProgressUpdates" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "serviceFee" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "startedAt" TIMESTAMP(3);

ALTER TABLE "Task" ALTER COLUMN "serviceFee" DROP DEFAULT;

-- CreateTable
CREATE TABLE "NotificationPreference" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "taskOffers" BOOLEAN NOT NULL DEFAULT true,
    "taskStatus" BOOLEAN NOT NULL DEFAULT true,
    "productUpdates" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Settlement" (
    "id" SERIAL NOT NULL,
    "walletId" INTEGER NOT NULL,
    "amount" INTEGER NOT NULL,
    "status" "SettlementStatus" NOT NULL DEFAULT 'PENDING',
    "paidAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Settlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssistantService" (
    "id" SERIAL NOT NULL,
    "assistantId" INTEGER NOT NULL,
    "categoryId" INTEGER NOT NULL,

    CONSTRAINT "AssistantService_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AvailabilitySlot" (
    "id" SERIAL NOT NULL,
    "assistantId" INTEGER NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "endMinute" INTEGER NOT NULL,

    CONSTRAINT "AvailabilitySlot_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskStep" (
    "id" SERIAL NOT NULL,
    "taskId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "order" INTEGER NOT NULL,
    "isDone" BOOLEAN NOT NULL DEFAULT false,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "TaskStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TaskExpense" (
    "id" SERIAL NOT NULL,
    "taskId" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "receiptUrl" TEXT,
    "status" "ExpenseStatus" NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskExpense_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" SERIAL NOT NULL,
    "taskId" INTEGER NOT NULL,
    "method" "PaymentMethod" NOT NULL DEFAULT 'SHAM_CASH',
    "amount" INTEGER NOT NULL,
    "proofUrl" TEXT NOT NULL,
    "transferReference" TEXT,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "rejectReason" TEXT,
    "reviewedById" INTEGER,
    "reviewedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SupportTicket" (
    "id" SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "topic" "SupportTopic" NOT NULL,
    "message" TEXT NOT NULL,
    "status" "SupportStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SupportTicket_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "NotificationPreference_userId_key" ON "NotificationPreference"("userId");

-- CreateIndex
CREATE INDEX "Settlement_walletId_status_idx" ON "Settlement"("walletId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "AssistantService_assistantId_categoryId_key" ON "AssistantService"("assistantId", "categoryId");

-- CreateIndex
CREATE INDEX "AvailabilitySlot_assistantId_idx" ON "AvailabilitySlot"("assistantId");

-- CreateIndex
CREATE INDEX "TaskStep_taskId_order_idx" ON "TaskStep"("taskId", "order");

-- CreateIndex
CREATE INDEX "TaskExpense_taskId_status_idx" ON "TaskExpense"("taskId", "status");

-- CreateIndex
CREATE INDEX "Payment_taskId_status_idx" ON "Payment"("taskId", "status");

-- CreateIndex
CREATE INDEX "Payment_status_createdAt_idx" ON "Payment"("status", "createdAt");

-- CreateIndex
CREATE INDEX "SupportTicket_userId_status_idx" ON "SupportTicket"("userId", "status");

-- CreateIndex
CREATE INDEX "Transaction_settlementId_idx" ON "Transaction"("settlementId");

-- AddForeignKey
ALTER TABLE "NotificationPreference" ADD CONSTRAINT "NotificationPreference_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "Settlement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Settlement" ADD CONSTRAINT "Settlement_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssistantService" ADD CONSTRAINT "AssistantService_assistantId_fkey" FOREIGN KEY ("assistantId") REFERENCES "AssistantProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssistantService" ADD CONSTRAINT "AssistantService_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AvailabilitySlot" ADD CONSTRAINT "AvailabilitySlot_assistantId_fkey" FOREIGN KEY ("assistantId") REFERENCES "AssistantProfile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskStep" ADD CONSTRAINT "TaskStep_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskExpense" ADD CONSTRAINT "TaskExpense_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SupportTicket" ADD CONSTRAINT "SupportTicket_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

