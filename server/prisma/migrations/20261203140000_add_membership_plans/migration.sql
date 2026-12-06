CREATE TYPE "PlanStatus" AS ENUM ('active', 'inactive');
CREATE TYPE "PlanDurationUnit" AS ENUM ('days', 'months');
CREATE TYPE "PlanType" AS ENUM ('monthly', 'quarterly', 'half_yearly', 'yearly', 'custom');

CREATE TABLE "MembershipPlan" (
  "id" VARCHAR(24) NOT NULL,
  "gymId" VARCHAR(24) NOT NULL,
  "name" VARCHAR(80) NOT NULL,
  "description" VARCHAR(1000) NOT NULL DEFAULT '',
  "type" "PlanType" NOT NULL DEFAULT 'custom',
  "durationValue" INTEGER NOT NULL,
  "durationUnit" "PlanDurationUnit" NOT NULL,
  "price" DECIMAL(10,2) NOT NULL,
  "benefits" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "status" "PlanStatus" NOT NULL DEFAULT 'active',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MembershipPlan_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MembershipPlan_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "MembershipPlan_gymId_id_key" ON "MembershipPlan"("gymId", "id");
CREATE UNIQUE INDEX "MembershipPlan_gymId_name_key" ON "MembershipPlan"("gymId", "name");
CREATE INDEX "MembershipPlan_gymId_status_createdAt_idx" ON "MembershipPlan"("gymId", "status", "createdAt");
