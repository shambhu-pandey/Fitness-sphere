CREATE TYPE "NotificationCategory" AS ENUM ('system', 'membership', 'payment', 'enquiry', 'billing', 'invitation');
CREATE TYPE "EmailDeliveryStatus" AS ENUM ('pending', 'processing', 'delivered', 'failed');

ALTER TABLE "PlatformInvoice"
  ADD COLUMN "subtotalAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN "taxRatePercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN "taxAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;
UPDATE "PlatformInvoice" SET "subtotalAmount" = "amount" WHERE "subtotalAmount" = 0;

CREATE TABLE "Notification" (
  "id" VARCHAR(24) NOT NULL,
  "gymId" VARCHAR(24),
  "recipientUserId" VARCHAR(24),
  "platformAdminId" VARCHAR(24),
  "category" "NotificationCategory" NOT NULL,
  "title" VARCHAR(160) NOT NULL,
  "preview" VARCHAR(300) NOT NULL,
  "href" VARCHAR(500),
  "dedupeKey" VARCHAR(180),
  "readAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Notification_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Notification_recipient_check" CHECK (
    ("platformAdminId" IS NOT NULL AND "gymId" IS NULL AND "recipientUserId" IS NULL) OR
    ("platformAdminId" IS NULL AND "gymId" IS NOT NULL AND "recipientUserId" IS NOT NULL)
  ),
  CONSTRAINT "Notification_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Notification_user_fkey" FOREIGN KEY ("gymId", "recipientUserId") REFERENCES "User"("gymId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "Notification_platformAdminId_fkey" FOREIGN KEY ("platformAdminId") REFERENCES "PlatformAdmin"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "Notification_dedupeKey_key" ON "Notification"("dedupeKey");
CREATE INDEX "Notification_gymId_recipientUserId_readAt_createdAt_idx" ON "Notification"("gymId", "recipientUserId", "readAt", "createdAt" DESC);
CREATE INDEX "Notification_platformAdminId_readAt_createdAt_idx" ON "Notification"("platformAdminId", "readAt", "createdAt" DESC);

CREATE TABLE "NotificationPreference" (
  "id" VARCHAR(24) NOT NULL,
  "gymId" VARCHAR(24),
  "userId" VARCHAR(24),
  "platformAdminId" VARCHAR(24),
  "emailEnabled" BOOLEAN NOT NULL DEFAULT TRUE,
  "disabledCategories" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "NotificationPreference_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "NotificationPreference_recipient_check" CHECK (
    ("platformAdminId" IS NOT NULL AND "gymId" IS NULL AND "userId" IS NULL) OR
    ("platformAdminId" IS NULL AND "gymId" IS NOT NULL AND "userId" IS NOT NULL)
  ),
  CONSTRAINT "NotificationPreference_user_fkey" FOREIGN KEY ("gymId", "userId") REFERENCES "User"("gymId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "NotificationPreference_platformAdminId_fkey" FOREIGN KEY ("platformAdminId") REFERENCES "PlatformAdmin"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "NotificationPreference_gymId_userId_key" ON "NotificationPreference"("gymId", "userId");
CREATE UNIQUE INDEX "NotificationPreference_platformAdminId_key" ON "NotificationPreference"("platformAdminId");

CREATE TABLE "EmailDeliveryJob" (
  "id" VARCHAR(24) NOT NULL,
  "gymId" VARCHAR(24),
  "templateKey" VARCHAR(80) NOT NULL,
  "encryptedPayload" TEXT NOT NULL,
  "idempotencyKey" VARCHAR(180) NOT NULL,
  "status" "EmailDeliveryStatus" NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  "availableAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lockedAt" TIMESTAMPTZ(3),
  "deliveredAt" TIMESTAMPTZ(3),
  "providerMessageId" VARCHAR(160),
  "lastErrorCode" VARCHAR(80),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "EmailDeliveryJob_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "EmailDeliveryJob_attempts_check" CHECK ("attempts" >= 0 AND "maxAttempts" BETWEEN 1 AND 10 AND "attempts" <= "maxAttempts"),
  CONSTRAINT "EmailDeliveryJob_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "EmailDeliveryJob_idempotencyKey_key" ON "EmailDeliveryJob"("idempotencyKey");
CREATE INDEX "EmailDeliveryJob_status_availableAt_createdAt_idx" ON "EmailDeliveryJob"("status", "availableAt", "createdAt");
CREATE INDEX "EmailDeliveryJob_gymId_status_createdAt_idx" ON "EmailDeliveryJob"("gymId", "status", "createdAt" DESC);
