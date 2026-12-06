
const jwt = require("jsonwebtoken");
const { prisma } = require("../config/prisma");
const { resolveTenantRecord } = require("./tenantMiddleware");

const USER_AUTH_SELECT = {
  id: true,
  gymId: true,
  name: true,
  email: true,
  role: true,
  permissions: true,
  status: true,
  passwordChangedAt: true,
};
const USER_AUTH_SELECT_LEGACY = Object.fromEntries(Object.entries(USER_AUTH_SELECT).filter(([field]) => field !== "passwordChangedAt"));
let passwordChangedAtColumnAvailable = true;

const findActiveRequestUser = async (decoded) => {
  const dbStart = process.hrtime.bigint();
  try {
    const query = {
      where: {
        gymId_id: {
          gymId: decoded.gymId,
          id: decoded.userId,
        },
      },
      select: USER_AUTH_SELECT,
    };
    if (!passwordChangedAtColumnAvailable) return prisma.user.findUnique({ ...query, select: USER_AUTH_SELECT_LEGACY });
    try {
      return await prisma.user.findUnique(query);
    } catch (error) {
      if (error.code !== "P2022") throw error;
      passwordChangedAtColumnAvailable = false;
      return prisma.user.findUnique({ ...query, select: USER_AUTH_SELECT_LEGACY });
    }
  } finally {
    console.log(
      `[DB] User lookup: ${(Number(process.hrtime.bigint() - dbStart) / 1e6).toFixed(2)} ms`
    );
  }
};

const invalidTokenResponse = (res) => res.status(401).json({
  success: false,
  message: "Invalid or expired authentication token.",
});

const protect = async (req, res, next) => {
  try {
    const token = req.cookies?.accessToken;

    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    if (typeof decoded.userId !== "string" || typeof decoded.gymId !== "string") {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired authentication token.",
      });
    }

    const user = await findActiveRequestUser(decoded);

    if (!user || user.status !== "active" || (user.passwordChangedAt && decoded.iat * 1000 < user.passwordChangedAt.getTime())) {
      return res.status(401).json({
        success: false,
        message: "Invalid or inactive user.",
      });
    }

    req.user = user;
    return next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      return res.status(401).json({
        success: false,
        message: "Invalid or expired authentication token.",
      });
    }
    return next(error);
  }
};

// On protected tenant routes, resolve the gym and current user concurrently.
// Both checks still complete before downstream handlers can access request data.
const resolveTenantAndProtect = async (req, res, next) => {
  try {
    const hostname = req.headers.host;
    if (!hostname) return res.status(400).json({ success: false, message: "Gym hostname is required." });
    const token = req.cookies?.accessToken;
    if (!token) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
      if (error instanceof jwt.JsonWebTokenError) return invalidTokenResponse(res);
      throw error;
    }

    if (typeof decoded.userId !== "string" || typeof decoded.gymId !== "string") {
      return invalidTokenResponse(res);
    }

    const [tenantResult, user] = await Promise.all([
      resolveTenantRecord(req),
      findActiveRequestUser(decoded),
    ]);

    if (tenantResult.error) return res.status(tenantResult.error.status).json(tenantResult.error.body);
    if (!user || user.status !== "active" || (user.passwordChangedAt && decoded.iat * 1000 < user.passwordChangedAt.getTime())) {
      return res.status(401).json({
        success: false,
        message: "Invalid or inactive user.",
      });
    }

    req.gym = tenantResult.gym;
    req.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
};

const authorizeRoles = (...roles) => {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        success: false,
        message: "You do not have permission to access this resource.",
      });
    }

    next();
  };
};

module.exports = { protect, resolveTenantAndProtect, authorizeRoles };

