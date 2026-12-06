CREATE TYPE "MediaTransferStatus" AS ENUM ('not_required', 'pending', 'complete', 'failed');

ALTER TABLE "GymApplication"
  ADD COLUMN "mediaUploadTokenHash" VARCHAR(64),
  ADD COLUMN "mediaUploadTokenExpiresAt" TIMESTAMPTZ(3),
  ADD COLUMN "mediaTransferStatus" "MediaTransferStatus" NOT NULL DEFAULT 'not_required',
  ADD COLUMN "mediaTransferError" VARCHAR(1000);
CREATE UNIQUE INDEX "GymApplication_mediaUploadTokenHash_key" ON "GymApplication"("mediaUploadTokenHash");

ALTER TABLE "Enquiry" ADD COLUMN "interestedPlanId" VARCHAR(24);
CREATE INDEX "Enquiry_gymId_interestedPlanId_idx" ON "Enquiry"("gymId", "interestedPlanId");
ALTER TABLE "Enquiry" ADD CONSTRAINT "Enquiry_gymId_interestedPlanId_fkey"
  FOREIGN KEY ("gymId", "interestedPlanId") REFERENCES "MembershipPlan"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
