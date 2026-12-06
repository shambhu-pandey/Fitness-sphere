CREATE TYPE "SaasBillingCycle" AS ENUM ('monthly', 'yearly');
CREATE TYPE "SaasSubscriptionStatus" AS ENUM ('trialing', 'active', 'past_due', 'suspended', 'cancelled');
CREATE TYPE "PlatformInvoiceStatus" AS ENUM ('pending', 'paid', 'overdue', 'void');
CREATE TYPE "PlatformPaymentProvider" AS ENUM ('razorpay');
CREATE TYPE "PlatformPaymentStatus" AS ENUM ('created', 'captured', 'failed', 'refunded');

CREATE TABLE "SaasPlan" (
    "id" VARCHAR(24) NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "description" VARCHAR(500) NOT NULL DEFAULT '',
    "monthlyPrice" DECIMAL(10,2) NOT NULL,
    "yearlyPrice" DECIMAL(10,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "memberLimit" INTEGER,
    "staffLimit" INTEGER,
    "features" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDemo" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SaasPlan_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "SaasSubscription" (
    "id" VARCHAR(24) NOT NULL,
    "gymId" VARCHAR(24) NOT NULL,
    "planId" VARCHAR(24) NOT NULL,
    "billingCycle" "SaasBillingCycle" NOT NULL DEFAULT 'monthly',
    "status" "SaasSubscriptionStatus" NOT NULL DEFAULT 'trialing',
    "trialStartAt" TIMESTAMPTZ(3),
    "trialEndAt" TIMESTAMPTZ(3),
    "currentPeriodStart" TIMESTAMPTZ(3),
    "currentPeriodEnd" TIMESTAMPTZ(3),
    "nextBillingAt" TIMESTAMPTZ(3),
    "gracePeriodEndAt" TIMESTAMPTZ(3),
    "cancelledAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SaasSubscription_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "SaasSubscription_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "SaasSubscription_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SaasPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "SaasSubscription_gymId_id_key" ON "SaasSubscription"("gymId", "id");

CREATE TABLE "PlatformInvoice" (
    "id" VARCHAR(24) NOT NULL,
    "gymId" VARCHAR(24) NOT NULL,
    "subscriptionId" VARCHAR(24) NOT NULL,
    "planId" VARCHAR(24) NOT NULL,
    "invoiceNumber" VARCHAR(50) NOT NULL,
    "billingCycle" "SaasBillingCycle" NOT NULL,
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "status" "PlatformInvoiceStatus" NOT NULL DEFAULT 'pending',
    "dueDate" TIMESTAMPTZ(3) NOT NULL,
    "paidAt" TIMESTAMPTZ(3),
    "idempotencyKey" VARCHAR(100),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlatformInvoice_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PlatformInvoice_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PlatformInvoice_gymId_subscriptionId_fkey" FOREIGN KEY ("gymId", "subscriptionId") REFERENCES "SaasSubscription"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PlatformInvoice_planId_fkey" FOREIGN KEY ("planId") REFERENCES "SaasPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "PlatformInvoice_gymId_id_key" ON "PlatformInvoice"("gymId", "id");

CREATE TABLE "PlatformPayment" (
    "id" VARCHAR(24) NOT NULL,
    "gymId" VARCHAR(24) NOT NULL,
    "invoiceId" VARCHAR(24) NOT NULL,
    "provider" "PlatformPaymentProvider" NOT NULL DEFAULT 'razorpay',
    "status" "PlatformPaymentStatus" NOT NULL DEFAULT 'created',
    "amount" DECIMAL(10,2) NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "razorpayOrderId" VARCHAR(100) NOT NULL,
    "razorpayPaymentId" VARCHAR(100),
    "paidAt" TIMESTAMPTZ(3),
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PlatformPayment_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PlatformPayment_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PlatformPayment_gymId_invoiceId_fkey" FOREIGN KEY ("gymId", "invoiceId") REFERENCES "PlatformInvoice"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "SaasPlan_code_key" ON "SaasPlan"("code");
CREATE INDEX "SaasPlan_isActive_sortOrder_idx" ON "SaasPlan"("isActive", "sortOrder");
CREATE UNIQUE INDEX "SaasSubscription_gymId_key" ON "SaasSubscription"("gymId");
CREATE INDEX "SaasSubscription_status_nextBillingAt_idx" ON "SaasSubscription"("status", "nextBillingAt");
CREATE UNIQUE INDEX "PlatformInvoice_invoiceNumber_key" ON "PlatformInvoice"("invoiceNumber");
CREATE UNIQUE INDEX "PlatformInvoice_gymId_idempotencyKey_key" ON "PlatformInvoice"("gymId", "idempotencyKey");
CREATE INDEX "PlatformInvoice_gymId_status_createdAt_idx" ON "PlatformInvoice"("gymId", "status", "createdAt");
CREATE INDEX "PlatformInvoice_gymId_subscriptionId_createdAt_idx" ON "PlatformInvoice"("gymId", "subscriptionId", "createdAt");
CREATE UNIQUE INDEX "PlatformPayment_razorpayOrderId_key" ON "PlatformPayment"("razorpayOrderId");
CREATE UNIQUE INDEX "PlatformPayment_razorpayPaymentId_key" ON "PlatformPayment"("razorpayPaymentId");
CREATE UNIQUE INDEX "PlatformPayment_gymId_id_key" ON "PlatformPayment"("gymId", "id");
CREATE INDEX "PlatformPayment_gymId_createdAt_idx" ON "PlatformPayment"("gymId", "createdAt");
CREATE INDEX "PlatformPayment_gymId_status_createdAt_idx" ON "PlatformPayment"("gymId", "status", "createdAt");

INSERT INTO "SaasPlan" (
    "id", "code", "name", "description", "monthlyPrice", "yearlyPrice",
    "currency", "memberLimit", "staffLimit", "features", "isActive",
    "isDemo", "sortOrder", "createdAt", "updatedAt"
) VALUES
    ('111111111111111111111111', 'starter', 'Starter', 'Demo pricing for essential gym operations.', 499.00, 4990.00, 'INR', 100, 3, ARRAY['Member management', 'Attendance tracking', 'Gym payments', 'Basic reports'], true, true, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('222222222222222222222222', 'professional', 'Professional', 'Demo pricing for growing gym teams.', 1499.00, 14990.00, 'INR', 500, 15, ARRAY['Everything in Starter', 'Advanced analytics', 'Team management', 'Priority support'], true, true, 2, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('333333333333333333333333', 'enterprise', 'Enterprise', 'Demo pricing for larger gym operations.', 4999.00, 49990.00, 'INR', 2000, 50, ARRAY['Everything in Professional', 'Flexible billing', 'Premium support', 'Custom onboarding'], true, true, 3, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP);

INSERT INTO "SaasSubscription" (
    "id", "gymId", "planId", "billingCycle", "status", "trialStartAt",
    "trialEndAt", "currentPeriodStart", "currentPeriodEnd", "nextBillingAt",
    "gracePeriodEndAt", "createdAt", "updatedAt"
)
SELECT
    LEFT(MD5('saas-trial-' || gym."id"), 24),
    gym."id",
    plan."id",
    'monthly',
    'trialing',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP + INTERVAL '7 days',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP + INTERVAL '7 days',
    CURRENT_TIMESTAMP + INTERVAL '7 days',
    CURRENT_TIMESTAMP + INTERVAL '14 days',
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "Gym" gym
CROSS JOIN "SaasPlan" plan
WHERE plan."code" = 'starter'
ON CONFLICT ("gymId") DO NOTHING;
