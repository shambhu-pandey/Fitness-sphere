-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('created', 'authorized', 'captured', 'failed', 'refunded', 'partially_refunded');

-- CreateEnum
CREATE TYPE "PaymentProvider" AS ENUM ('razorpay');

-- CreateEnum
CREATE TYPE "PaymentMethod" AS ENUM ('upi', 'card');

-- CreateEnum
CREATE TYPE "AutoRenewalStatus" AS ENUM ('pending', 'authenticated', 'active', 'paused', 'cancelled', 'halted');

-- CreateEnum
CREATE TYPE "WebhookProcessingStatus" AS ENUM ('received', 'processed', 'failed');

-- AlterTable
ALTER TABLE "Membership" ALTER COLUMN "updatedAt" DROP DEFAULT;

-- CreateTable
-- CreateTable
CREATE TABLE "Payment" (
    "id" VARCHAR(24) NOT NULL,
    "gymId" VARCHAR(24) NOT NULL,
    "memberId" VARCHAR(24) NOT NULL,
    "planId" VARCHAR(24) NOT NULL,
    "membershipId" VARCHAR(24),
    "autoRenewalId" VARCHAR(24),
    "provider" "PaymentProvider" NOT NULL DEFAULT 'razorpay',

    -- Updated: method is nullable because checkout has not selected a method yet.
    "method" "PaymentMethod",

    "status" "PaymentStatus" NOT NULL DEFAULT 'created',
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "razorpayOrderId" VARCHAR(100),
    "razorpayPaymentId" VARCHAR(100),
    "idempotencyKey" VARCHAR(100),
    "receipt" VARCHAR(100),
    "metadata" JSONB,
    "paidAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AutoRenewal" (
    "id" VARCHAR(24) NOT NULL,
    "gymId" VARCHAR(24) NOT NULL,
    "memberId" VARCHAR(24) NOT NULL,
    "planId" VARCHAR(24) NOT NULL,
    "razorpayPlanId" VARCHAR(100) NOT NULL,
    "razorpaySubscriptionId" VARCHAR(100),
    "paymentMethod" "PaymentMethod" NOT NULL,
    "status" "AutoRenewalStatus" NOT NULL DEFAULT 'pending',
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "totalCount" INTEGER NOT NULL DEFAULT 12,
    "paidCount" INTEGER NOT NULL DEFAULT 0,
    "consentAt" TIMESTAMPTZ(3),
    "nextChargeAt" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "AutoRenewal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaymentWebhookEvent" (
    "id" TEXT NOT NULL,
    "razorpayEventId" VARCHAR(150) NOT NULL,
    "eventType" VARCHAR(100) NOT NULL,
    "processingStatus" "WebhookProcessingStatus" NOT NULL DEFAULT 'received',
    "payload" JSONB NOT NULL,
    "processedAt" TIMESTAMPTZ(3),
    "lastError" VARCHAR(1000),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PaymentWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Payment_razorpayOrderId_key" ON "Payment"("razorpayOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_razorpayPaymentId_key" ON "Payment"("razorpayPaymentId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_idempotencyKey_key" ON "Payment"("idempotencyKey");

-- CreateIndex
CREATE INDEX "Payment_gymId_memberId_createdAt_idx" ON "Payment"("gymId", "memberId", "createdAt");

-- CreateIndex
CREATE INDEX "Payment_gymId_status_createdAt_idx" ON "Payment"("gymId", "status", "createdAt");

-- CreateIndex
CREATE INDEX "Payment_gymId_planId_idx" ON "Payment"("gymId", "planId");

-- CreateIndex
CREATE INDEX "Payment_gymId_membershipId_idx" ON "Payment"("gymId", "membershipId");

-- CreateIndex
CREATE INDEX "Payment_gymId_autoRenewalId_idx" ON "Payment"("gymId", "autoRenewalId");

-- CreateIndex
CREATE UNIQUE INDEX "Payment_gymId_id_key" ON "Payment"("gymId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "AutoRenewal_razorpaySubscriptionId_key" ON "AutoRenewal"("razorpaySubscriptionId");

-- CreateIndex
CREATE INDEX "AutoRenewal_gymId_memberId_status_idx" ON "AutoRenewal"("gymId", "memberId", "status");

-- CreateIndex
CREATE INDEX "AutoRenewal_gymId_status_nextChargeAt_idx" ON "AutoRenewal"("gymId", "status", "nextChargeAt");

-- CreateIndex
CREATE INDEX "AutoRenewal_gymId_planId_idx" ON "AutoRenewal"("gymId", "planId");

-- CreateIndex
CREATE UNIQUE INDEX "AutoRenewal_gymId_id_key" ON "AutoRenewal"("gymId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentWebhookEvent_razorpayEventId_key" ON "PaymentWebhookEvent"("razorpayEventId");

-- CreateIndex
CREATE INDEX "PaymentWebhookEvent_processingStatus_createdAt_idx" ON "PaymentWebhookEvent"("processingStatus", "createdAt");

-- CreateIndex
CREATE INDEX "PaymentWebhookEvent_eventType_createdAt_idx" ON "PaymentWebhookEvent"("eventType", "createdAt");

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_gymId_memberId_fkey" FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_gymId_planId_fkey" FOREIGN KEY ("gymId", "planId") REFERENCES "MembershipPlan"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_gymId_membershipId_fkey" FOREIGN KEY ("gymId", "membershipId") REFERENCES "Membership"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_gymId_autoRenewalId_fkey" FOREIGN KEY ("gymId", "autoRenewalId") REFERENCES "AutoRenewal"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutoRenewal" ADD CONSTRAINT "AutoRenewal_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutoRenewal" ADD CONSTRAINT "AutoRenewal_gymId_memberId_fkey" FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AutoRenewal" ADD CONSTRAINT "AutoRenewal_gymId_planId_fkey" FOREIGN KEY ("gymId", "planId") REFERENCES "MembershipPlan"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
