CREATE INDEX IF NOT EXISTS "Gym_createdAt_status_idx"
  ON "Gym"("createdAt", "status");

CREATE INDEX IF NOT EXISTS "User_gymId_role_createdAt_idx"
  ON "User"("gymId", "role", "createdAt");

CREATE INDEX IF NOT EXISTS "User_createdAt_role_idx"
  ON "User"("createdAt", "role");

CREATE INDEX IF NOT EXISTS "Member_gymId_joiningDate_idx"
  ON "Member"("gymId", "joiningDate");

CREATE INDEX IF NOT EXISTS "Membership_gymId_createdAt_idx"
  ON "Membership"("gymId", "createdAt");

CREATE INDEX IF NOT EXISTS "SaasSubscription_planId_status_createdAt_idx"
  ON "SaasSubscription"("planId", "status", "createdAt");

CREATE INDEX IF NOT EXISTS "PlatformInvoice_status_paidAt_idx"
  ON "PlatformInvoice"("status", "paidAt");

CREATE INDEX IF NOT EXISTS "PlatformInvoice_status_dueDate_idx"
  ON "PlatformInvoice"("status", "dueDate");

CREATE INDEX IF NOT EXISTS "PlatformPayment_gymId_status_paidAt_idx"
  ON "PlatformPayment"("gymId", "status", "paidAt");

CREATE INDEX IF NOT EXISTS "PlatformPayment_status_paidAt_idx"
  ON "PlatformPayment"("status", "paidAt");

CREATE INDEX IF NOT EXISTS "PlatformPayment_status_refundedAt_idx"
  ON "PlatformPayment"("status", "refundedAt");

CREATE INDEX IF NOT EXISTS "Payment_gymId_status_refundedAt_idx"
  ON "Payment"("gymId", "status", "refundedAt");
