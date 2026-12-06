CREATE TYPE "GymApplicationStatus" AS ENUM ('submitted', 'under_review', 'changes_requested', 'approved', 'rejected');

CREATE TABLE "GymApplication" (
    "id" VARCHAR(24) NOT NULL,
    "gymName" VARCHAR(120) NOT NULL,
    "legalName" VARCHAR(160),
    "description" VARCHAR(2000) NOT NULL DEFAULT '',
    "email" VARCHAR(150) NOT NULL,
    "phone" VARCHAR(30) NOT NULL,
    "ownerName" VARCHAR(120) NOT NULL,
    "ownerEmail" VARCHAR(150) NOT NULL,
    "ownerPhone" VARCHAR(30) NOT NULL,
    "address" JSONB NOT NULL,
    "websiteDetails" JSONB NOT NULL DEFAULT '{}',
    "status" "GymApplicationStatus" NOT NULL DEFAULT 'submitted',
    "internalNotes" VARCHAR(4000) NOT NULL DEFAULT '',
    "reviewMessage" VARCHAR(2000) NOT NULL DEFAULT '',
    "reviewedBy" VARCHAR(24),
    "reviewedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "GymApplication_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "GymApplication_status_createdAt_idx" ON "GymApplication"("status", "createdAt");
CREATE INDEX "GymApplication_ownerEmail_createdAt_idx" ON "GymApplication"("ownerEmail", "createdAt");
