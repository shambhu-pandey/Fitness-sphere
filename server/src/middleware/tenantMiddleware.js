
const Gym = require("../models/Gym");

// Cache tenant details for 30 seconds
const tenantCache = new Map();
const CACHE_TTL = 30 * 1000;

const getTenantSlug = (req) => {
  if (process.env.NODE_ENV !== "production") {
    const devSlug = req.headers["x-tenant-slug"];
    if (devSlug) return String(devSlug).trim().toLowerCase();
  }

  const hostname = (req.hostname || "").toLowerCase().replace(/\.$/, "");
  const baseDomain = process.env.BASE_DOMAIN;

  if (!baseDomain) return null;

  const suffix = `.${baseDomain.toLowerCase()}`;

  if (!hostname.endsWith(suffix)) return null;

  const slug = hostname.slice(0, -suffix.length);

  if (!slug || slug.includes(".")) return null;

  return slug;
};

const resolveTenant = async (req, res, next) => {
  try {
    const slug = getTenantSlug(req);

    if (!slug) {
      return res.status(400).json({
        success: false,
        message: "Gym subdomain is required",
      });
    }

    const cached = tenantCache.get(slug);

    let gym;

    if (cached && Date.now() - cached.cachedAt < CACHE_TTL) {
      gym = cached.gym;
    } else {
      const dbStart = process.hrtime.bigint();

      gym = await Gym.findOne({ slug }).select(
        "_id gymName slug status timezone"
      ).lean();

      const dbTime =
        Number(process.hrtime.bigint() - dbStart) / 1e6;

      console.log(`[DB] Tenant lookup: ${dbTime.toFixed(2)} ms`);

      if (gym) {
        tenantCache.set(slug, {
          gym,
          cachedAt: Date.now(),
        });
      } else {
        tenantCache.delete(slug);
      }
    }

    if (!gym) {
      return res.status(404).json({
        success: false,
        message: "Gym not found",
      });
    }

    req.gym = gym;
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

  next();
};

const verifyUserTenant = (req, res, next) => {
  if (req.user.gymId.toString() !== req.gym._id.toString()) {
    return res.status(403).json({
      success: false,
      message: "Access denied for this gym",
    });
  }

  next();
};

module.exports = {
  resolveTenant,
  requireActiveGym,
  verifyUserTenant,
};
