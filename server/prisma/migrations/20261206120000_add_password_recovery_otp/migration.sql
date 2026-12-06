ALTER TABLE "PasswordResetToken"
  ADD COLUMN "otpHash" VARCHAR(60),
  ADD COLUMN "attempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "verifiedAt" TIMESTAMPTZ(3),
  ADD COLUMN "verificationTokenHash" VARCHAR(64);

CREATE UNIQUE INDEX "PasswordResetToken_verificationTokenHash_key"
  ON "PasswordResetToken"("verificationTokenHash");

ALTER TABLE "PasswordResetToken"
  ADD CONSTRAINT "PasswordResetToken_attempts_check" CHECK ("attempts" >= 0 AND "attempts" <= 5);
