ALTER TABLE "GymDomain"
  ADD COLUMN "cloudflareHostnameId" VARCHAR(36),
  ADD COLUMN "dnsVerifiedAt" TIMESTAMPTZ(3),
  ADD COLUMN "httpsVerifiedAt" TIMESTAMPTZ(3),
  ADD COLUMN "verificationError" VARCHAR(500);

CREATE UNIQUE INDEX "GymDomain_cloudflareHostnameId_key"
  ON "GymDomain"("cloudflareHostnameId");
