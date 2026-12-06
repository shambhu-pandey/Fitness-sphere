-- AlterEnum
ALTER TYPE "WebhookProcessingStatus" ADD VALUE 'processing';

-- AlterTable
ALTER TABLE "PaymentWebhookEvent" ADD COLUMN     "processingStartedAt" TIMESTAMPTZ(3);

-- CreateIndex
CREATE INDEX "PaymentWebhookEvent_processingStatus_processingStartedAt_idx" ON "PaymentWebhookEvent"("processingStatus", "processingStartedAt");
