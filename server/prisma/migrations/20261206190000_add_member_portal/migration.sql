CREATE TYPE "MemberPortalRequestType" AS ENUM ('purchase', 'renewal', 'upgrade');
CREATE TYPE "MemberPortalRequestStatus" AS ENUM ('pending', 'approved', 'rejected', 'completed');

CREATE TABLE "MemberPortalRequest" (
  "id" VARCHAR(24) NOT NULL,
  "gymId" VARCHAR(24) NOT NULL,
  "memberId" VARCHAR(24) NOT NULL,
  "requestType" "MemberPortalRequestType" NOT NULL,
  "requestedPlanId" VARCHAR(24) NOT NULL,
  "currentMembershipId" VARCHAR(24),
  "status" "MemberPortalRequestStatus" NOT NULL DEFAULT 'pending',
  "message" VARCHAR(1000) NOT NULL DEFAULT '',
  "reviewerNote" VARCHAR(1000) NOT NULL DEFAULT '',
  "reviewedBy" VARCHAR(24),
  "reviewedAt" TIMESTAMPTZ(3),
  "completedAt" TIMESTAMPTZ(3),
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MemberPortalRequest_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "GymAnnouncement" (
  "id" VARCHAR(24) NOT NULL,
  "gymId" VARCHAR(24) NOT NULL,
  "authorUserId" VARCHAR(24) NOT NULL,
  "title" VARCHAR(150) NOT NULL,
  "body" TEXT NOT NULL,
  "publishedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "GymAnnouncement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MemberPortalRequest_gymId_id_key" ON "MemberPortalRequest"("gymId", "id");
CREATE INDEX "MemberPortalRequest_gymId_memberId_createdAt_idx" ON "MemberPortalRequest"("gymId", "memberId", "createdAt");
CREATE INDEX "MemberPortalRequest_gymId_status_createdAt_idx" ON "MemberPortalRequest"("gymId", "status", "createdAt");
CREATE INDEX "MemberPortalRequest_gymId_requestedPlanId_idx" ON "MemberPortalRequest"("gymId", "requestedPlanId");

CREATE UNIQUE INDEX "GymAnnouncement_gymId_id_key" ON "GymAnnouncement"("gymId", "id");
CREATE INDEX "GymAnnouncement_gymId_publishedAt_createdAt_idx" ON "GymAnnouncement"("gymId", "publishedAt", "createdAt");

ALTER TABLE "MemberPortalRequest" ADD CONSTRAINT "MemberPortalRequest_gymId_fkey"
  FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MemberPortalRequest" ADD CONSTRAINT "MemberPortalRequest_gymId_memberId_fkey"
  FOREIGN KEY ("gymId", "memberId") REFERENCES "Member"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MemberPortalRequest" ADD CONSTRAINT "MemberPortalRequest_gymId_requestedPlanId_fkey"
  FOREIGN KEY ("gymId", "requestedPlanId") REFERENCES "MembershipPlan"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MemberPortalRequest" ADD CONSTRAINT "MemberPortalRequest_gymId_currentMembershipId_fkey"
  FOREIGN KEY ("gymId", "currentMembershipId") REFERENCES "Membership"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "MemberPortalRequest" ADD CONSTRAINT "MemberPortalRequest_gymId_reviewedBy_fkey"
  FOREIGN KEY ("gymId", "reviewedBy") REFERENCES "User"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "GymAnnouncement" ADD CONSTRAINT "GymAnnouncement_gymId_fkey"
  FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "GymAnnouncement" ADD CONSTRAINT "GymAnnouncement_gymId_authorUserId_fkey"
  FOREIGN KEY ("gymId", "authorUserId") REFERENCES "User"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
