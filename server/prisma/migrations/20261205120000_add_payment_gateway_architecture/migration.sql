-- Batch 5: separate gym-member payment collection from BMW-GYM SaaS billing.
CREATE TYPE "PaymentAccountProvider" AS ENUM ('razorpay');
CREATE TYPE "GymPaymentAccountStatus" AS ENUM ('not_started', 'pending', 'active', 'rejected', 'restricted');
CREATE TYPE "PaymentTransferStatus" AS ENUM ('not_applicable', 'pending', 'processed', 'failed', 'reversed');

ALTER TYPE "PaymentProvider" ADD VALUE 'manual';
ALTER TYPE "PaymentMethod" ADD VALUE 'cash';

ALTER TABLE "SaasSubscription"
  ADD COLUMN "razorpaySubscriptionId" VARCHAR(100),
  ADD COLUMN "paymentFailureCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "lastPaymentFailureAt" TIMESTAMPTZ(3),
  ADD COLUMN "lastReminderAt" TIMESTAMPTZ(3);

ALTER TABLE "PlatformPayment"
  ADD COLUMN "failureReason" VARCHAR(500),
  ADD COLUMN "refundAmount" DECIMAL(10,2),
  ADD COLUMN "refundedAt" TIMESTAMPTZ(3);

ALTER TABLE "Payment"
  ADD COLUMN "platformFeeAmount" DECIMAL(10,2),
  ADD COLUMN "gymAmount" DECIMAL(10,2),
  ADD COLUMN "transferStatus" "PaymentTransferStatus" NOT NULL DEFAULT 'not_applicable',
  ADD COLUMN "razorpayTransferId" VARCHAR(100),
  ADD COLUMN "refundAmount" DECIMAL(10,2),
  ADD COLUMN "refundedAt" TIMESTAMPTZ(3),
  ADD COLUMN "refundReference" VARCHAR(100),
  ADD COLUMN "offlineApprovedAt" TIMESTAMPTZ(3),
  ADD COLUMN "offlineApprovedBy" VARCHAR(24);

CREATE TABLE "GymPaymentAccount" (
  "id" VARCHAR(24) NOT NULL,
  "gymId" VARCHAR(24) NOT NULL,
  "provider" "PaymentAccountProvider" NOT NULL DEFAULT 'razorpay',
  "razorpayAccountId" VARCHAR(100),
  "status" "GymPaymentAccountStatus" NOT NULL DEFAULT 'not_started',
  "requestedAt" TIMESTAMPTZ(3),
  "verifiedAt" TIMESTAMPTZ(3),
  "rejectionReason" VARCHAR(500),
  "metadata" JSONB,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GymPaymentAccount_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GymPaymentAccount_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "SaasSubscription_razorpaySubscriptionId_key" ON "SaasSubscription"("razorpaySubscriptionId");
CREATE UNIQUE INDEX "Payment_razorpayTransferId_key" ON "Payment"("razorpayTransferId");
CREATE UNIQUE INDEX "GymPaymentAccount_gymId_key" ON "GymPaymentAccount"("gymId");
CREATE UNIQUE INDEX "GymPaymentAccount_razorpayAccountId_key" ON "GymPaymentAccount"("razorpayAccountId");
CREATE INDEX "Payment_gymId_provider_method_createdAt_idx" ON "Payment"("gymId", "provider", "method", "createdAt");
CREATE INDEX "Payment_gymId_transferStatus_createdAt_idx" ON "Payment"("gymId", "transferStatus", "createdAt");
CREATE INDEX "GymPaymentAccount_status_updatedAt_idx" ON "GymPaymentAccount"("status", "updatedAt");
