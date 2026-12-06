CREATE TYPE "EnquiryStatus" AS ENUM ('new', 'contacted', 'converted', 'lost');

CREATE TABLE "Enquiry" (
    "id" VARCHAR(24) NOT NULL,
    "gymId" VARCHAR(24) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "phone" VARCHAR(20) NOT NULL,
    "email" VARCHAR(150),
    "message" VARCHAR(1000) NOT NULL DEFAULT '',
    "source" VARCHAR(50) NOT NULL DEFAULT 'walk_in',
    "status" "EnquiryStatus" NOT NULL DEFAULT 'new',
    "assignedTo" VARCHAR(24),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Enquiry_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Enquiry_gymId_fkey" FOREIGN KEY ("gymId") REFERENCES "Gym"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "Enquiry_gymId_assignedTo_fkey" FOREIGN KEY ("gymId", "assignedTo") REFERENCES "User"("gymId", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "Enquiry_gymId_id_key" ON "Enquiry"("gymId", "id");
CREATE INDEX "Enquiry_gymId_status_createdAt_idx" ON "Enquiry"("gymId", "status", "createdAt");
CREATE INDEX "Enquiry_gymId_createdAt_idx" ON "Enquiry"("gymId", "createdAt");
CREATE INDEX "Enquiry_gymId_phone_idx" ON "Enquiry"("gymId", "phone");
CREATE INDEX "Payment_gymId_status_paidAt_idx" ON "Payment"("gymId", "status", "paidAt");
