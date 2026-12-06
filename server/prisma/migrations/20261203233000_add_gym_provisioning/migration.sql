CREATE TYPE "GymProvisioningStatus" AS ENUM ('not_started', 'provisioning', 'provisioned', 'failed');
CREATE TYPE "GymDomainStatus" AS ENUM ('reserved', 'pending_verification', 'active', 'failed');
CREATE TYPE "OwnerInvitationStatus" AS ENUM ('pending', 'sent', 'accepted', 'expired', 'delivery_failed');

ALTER TABLE "GymApplication"
  ADD COLUMN "provisioningStatus" "GymProvisioningStatus" NOT NULL DEFAULT 'not_started',
  ADD COLUMN "provisioningError" VARCHAR(1000),
  ADD COLUMN "provisioningStartedAt" TIMESTAMPTZ(3),
  ADD COLUMN "provisionedAt" TIMESTAMPTZ(3),
  ADD COLUMN "provisionedBy" VARCHAR(24);

ALTER TABLE "Gym" ADD COLUMN "applicationId" VARCHAR(24);
CREATE UNIQUE INDEX "Gym_applicationId_key" ON "Gym"("applicationId");
ALTER TABLE "Gym" ADD CONSTRAINT "Gym_applicationId_fkey"
  FOREIGN KEY ("applicationId") REFERENCES "GymApplication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "GymDomain" (
  "id" VARCHAR(24) NOT NULL,
  "gymId" VARCHAR(24) NOT NULL,
  "hostname" VARCHAR(253) NOT NULL,
  "isPrimary" BOOLEAN NOT NULL DEFAULT false,
  "status" "GymDomainStatus" NOT NULL DEFAULT 'reserved',
  "verifiedAt" TIMESTAMPTZ(3),
  "activatedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GymDomain_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "GymDomain_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "GymDomain_hostname_key" ON "GymDomain"("hostname");
CREATE UNIQUE INDEX "GymDomain_one_primary_per_gym" ON "GymDomain"("gymId") WHERE "isPrimary";
CREATE INDEX "GymDomain_gymId_status_idx" ON "GymDomain"("gymId", "status");

CREATE TABLE "OwnerInvitation" (
  "id" VARCHAR(24) NOT NULL,
  "gymId" VARCHAR(24) NOT NULL,
  "userId" VARCHAR(24) NOT NULL,
  "email" VARCHAR(150) NOT NULL,
  "tokenHash" VARCHAR(64) NOT NULL,
  "status" "OwnerInvitationStatus" NOT NULL DEFAULT 'pending',
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "acceptedAt" TIMESTAMPTZ(3),
  "sentAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OwnerInvitation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OwnerInvitation_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "OwnerInvitation_gymId_userId_fkey" FOREIGN KEY ("gymId", "userId") REFERENCES "User"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OwnerInvitation_tokenHash_key" ON "OwnerInvitation"("tokenHash");
CREATE UNIQUE INDEX "OwnerInvitation_gymId_email_key" ON "OwnerInvitation"("gymId", "email");
CREATE UNIQUE INDEX "OwnerInvitation_gymId_id_key" ON "OwnerInvitation"("gymId", "id");
CREATE INDEX "OwnerInvitation_status_expiresAt_idx" ON "OwnerInvitation"("status", "expiresAt");
