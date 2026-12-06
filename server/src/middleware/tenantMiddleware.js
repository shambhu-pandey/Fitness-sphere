
const { prisma } = require("../config/prisma");
const crypto = require("node:crypto");
const { verifyDomainVerificationToken } = require("../utils/domainVerificationToken");
const {
  hasGymAccess,
  hasSaasSubscriptionAccess,
} = require("../utils/saasSubscriptionAccess");

// Cache tenant details for 30 seconds
const tenantCache = new Map();
const CACHE_TTL = 30 * 1000;
const TENANT_CACHE_LIMIT = 500;

const getTenantSlug = (req) => {
  if (process.env.NODE_ENV !== "production") {
    const devSlug = req.headers["x-tenant-slug"];
    if (devSlug && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(String(devSlug).trim().toLowerCase())) return String(devSlug).trim().toLowerCase();
  }
  return null;
};

const getRequestHostname = (req) => {
  let authority = String(req.headers.host || "").trim();
  const edgeToken = process.env.EDGE_ROUTER_TOKEN;
  const suppliedEdgeToken = req.headers["x-fs-edge-token"];
  const originalHost = req.headers["x-fs-original-host"];
  if (process.env.NODE_ENV === "production" && edgeToken && suppliedEdgeToken && originalHost) {
    const expected = Buffer.from(edgeToken);
    const actual = Buffer.from(String(suppliedEdgeToken));
    if (expected.length === actual.length && crypto.timingSafeEqual(expected, actual)) authority = String(originalHost);
  }
  if (!authority || authority.includes(",") || /[\s/@\\]/.test(authority)) return null;
  try {
    const hostname = new URL(`http://${authority}`).hostname.toLowerCase().replace(/\.$/, "");
    return hostname && hostname.length <= 253 ? hostname : null;
  } catch { return null; }
};

const findTenantBySlug = async (slug) => {
  const cached = tenantCache.get(slug);

  if (cached && Date.now() - cached.cachedAt < CACHE_TTL) {
    tenantCache.delete(slug);
    tenantCache.set(slug, cached);
    return cached.gym;
  }
  if (cached) tenantCache.delete(slug);

  const dbStart = process.hrtime.bigint();
  const record = await prisma.gym.findUnique({
    where: { slug },
    select: {
      id: true,
      gymName: true,
      slug: true,
      status: true,
      timezone: true,
      email: true,
      phone: true,
      address: true,
      logo: true,
      websiteSettings: true,
      websitePublishedAt: true,
      saasSubscription: {
        select: {
          status: true,
          trialEndAt: true,
          currentPeriodEnd: true,
          gracePeriodEndAt: true,
        },
      },
    },
  });
  console.log(
    `[DB] Tenant lookup: ${(Number(process.hrtime.bigint() - dbStart) / 1e6).toFixed(2)} ms`
  );
  const gym = record ? { ...record, _id: record.id } : null;

  if (gym) {
    tenantCache.set(slug, {
      gym,
      cachedAt: Date.now(),
    });
    while (tenantCache.size > TENANT_CACHE_LIMIT) tenantCache.delete(tenantCache.keys().next().value);
  } else {
    tenantCache.delete(slug);
  }

  return gym;
};

const resolveTenantRecord = async (req) => {
  const slug = getTenantSlug(req);
  if (slug) {
    const gym = await findTenantBySlug(slug);
    return gym ? { gym } : { error: { status: 404, body: { success: false, message: "Gym not found" } } };
  }

  const hostname = getRequestHostname(req);
  if (!hostname) return { error: { status: 400, body: { success: false, code: "INVALID_HOSTNAME", message: "A valid gym hostname is required." } } };
  const mapping = await prisma.gymDomain.findUnique({
    where: { hostname },
    select: {
      id: true, hostname: true, status: true, verifiedAt: true, activatedAt: true,
      gym: { select: { id: true, gymName: true, slug: true, status: true, timezone: true, email: true, phone: true, address: true, logo: true, websiteSettings: true, websitePublishedAt: true, saasSubscription: { select: { status: true, trialEndAt: true, currentPeriodEnd: true, gracePeriodEndAt: true } } } },
    },
  });
  if (!mapping) return { error: { status: 404, body: { success: false, code: "DOMAIN_NOT_FOUND", message: "This hostname is not connected to a gym." } } };
  const verificationProbe = mapping.status !== "active" || !mapping.verifiedAt || !mapping.activatedAt;
  if (verificationProbe && !verifyDomainVerificationToken(req.headers["x-fs-domain-verification"], hostname, mapping.gym?.slug)) {
    return { error: { status: 503, body: { success: false, code: "DOMAIN_NOT_ACTIVE", message: "This gym website domain is not active yet." } } };
  }
  return mapping.gym ? { gym: { ...mapping.gym, _id: mapping.gym.id } } : { error: { status: 404, body: { success: false, message: "Gym not found" } } };
};

const resolveTenant = async (req, res, next) => {
  try {
    const result = await resolveTenantRecord(req);
    if (result.error) return res.status(result.error.status).json(result.error.body);
    req.gym = result.gym;
    next();
  } catch (error) {
    next(error);
  }
};

const requireActiveGym = (req, res, next) => {
  if (req.gym.status !== "active") {
    return res.status(403).json({
      success: false,
      message: "This gym account is currently suspended",
    });
  }

  if (!hasSaasSubscriptionAccess(req.gym.saasSubscription)) {
    return res.status(403).json({
      success: false,
      code: "SAAS_SUBSCRIPTION_REQUIRED",
      message: "Your software subscription is inactive. Visit Subscriptions to restore access.",
    });
  }

  next();
};

const requireOwnerBillingAccess = (req, res, next) => {
  if (!hasGymAccess(req.gym) && req.user.role !== "GYM_OWNER") {
    return res.status(403).json({
      success: false,
      message: "Only the gym owner can access billing while the subscription is inactive.",
    });
  }
  next();
};

const invalidateTenantCache = (slug) => {
  if (slug) tenantCache.delete(String(slug).trim().toLowerCase());
};

const verifyUserTenant = (req, res, next) => {
  if (req.user.gymId !== req.gym.id) {
    return res.status(403).json({
      success: false,
      message: "Access denied for this gym",
    });
  }

  next();
};

module.exports = {
  resolveTenant,
  findTenantBySlug,
  getTenantSlug,
  getRequestHostname,
  resolveTenantRecord,
  invalidateTenantCache,
  requireOwnerBillingAccess,
  requireActiveGym,
  verifyUserTenant,
};
