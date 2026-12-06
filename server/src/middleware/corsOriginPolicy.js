const { prisma } = require("../config/prisma");

const getConfiguredOrigins = () => [process.env.CLIENT_URL || (process.env.NODE_ENV === "production" ? "" : "http://localhost:5173"), ...(process.env.CLIENT_URLS || "").split(",")]
  .filter(Boolean)
  .map((origin) => origin.trim())
  .filter((origin) => {
    try { return new URL(origin).origin === origin; } catch { return false; }
  });

const isVerifiedTenantOrigin = async (origin) => {
  let hostname;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== "https:" || parsed.origin !== origin) return false;
    hostname = parsed.hostname.toLowerCase().replace(/\.$/, "");
  } catch { return false; }
  const mapping = await prisma.gymDomain.findUnique({ where: { hostname }, select: { status: true, verifiedAt: true, activatedAt: true } });
  return Boolean(mapping && mapping.status === "active" && mapping.verifiedAt && mapping.activatedAt);
};

const corsOriginAllowed = async (origin) => {
  if (!origin) return true;
  if (getConfiguredOrigins().includes(origin)) return true;
  if (process.env.NODE_ENV !== "production") return false;
  return isVerifiedTenantOrigin(origin);
};

module.exports = { corsOriginAllowed, getConfiguredOrigins, isVerifiedTenantOrigin };
