CREATE TABLE "PasswordResetToken" (
    "id" VARCHAR(24) NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "userId" VARCHAR(24),
    "platformAdminId" VARCHAR(24),
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    "usedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "PasswordResetToken_owner_check" CHECK (("userId" IS NULL) <> ("platformAdminId" IS NULL)),
    CONSTRAINT "PasswordResetToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "PasswordResetToken_platformAdminId_fkey" FOREIGN KEY ("platformAdminId") REFERENCES "PlatformAdmin"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
ALTER TABLE "User" ADD COLUMN "passwordChangedAt" TIMESTAMPTZ(3);
ALTER TABLE "PlatformAdmin" ADD COLUMN "passwordChangedAt" TIMESTAMPTZ(3);
CREATE UNIQUE INDEX "PasswordResetToken_tokenHash_key" ON "PasswordResetToken"("tokenHash");
CREATE INDEX "PasswordResetToken_userId_expiresAt_idx" ON "PasswordResetToken"("userId", "expiresAt");
CREATE INDEX "PasswordResetToken_platformAdminId_expiresAt_idx" ON "PasswordResetToken"("platformAdminId", "expiresAt");
