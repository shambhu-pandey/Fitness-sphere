const jwt = require("jsonwebtoken");
const { prisma } = require("../config/prisma");

const platformCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
  maxAge: 8 * 60 * 60 * 1000,
};
let passwordChangedAtColumnAvailable = true;

const protectPlatformAdmin = async (req, res, next) => {
  try {
    const token = req.cookies?.platformAccessToken;
    if (!token) return res.status(401).json({ success: false, message: "Platform administrator authentication required." });

    let decoded;
    try {
      decoded = jwt.verify(token, process.env.JWT_SECRET);
    } catch (error) {
      if (error instanceof jwt.JsonWebTokenError) {
        return res.status(401).json({ success: false, message: "Invalid or expired platform session." });
      }
      throw error;
    }

    if (decoded.type !== "platform_admin" || typeof decoded.platformAdminId !== "string") {
      return res.status(401).json({ success: false, message: "Invalid or expired platform session." });
    }

    const adminQuery = {
      where: { id: decoded.platformAdminId },
      select: { id: true, name: true, email: true, isActive: true, passwordChangedAt: true },
    };
    let admin;
    const legacyAdminQuery = { where: adminQuery.where, select: { id: true, name: true, email: true, isActive: true } };
    if (!passwordChangedAtColumnAvailable) admin = await prisma.platformAdmin.findUnique(legacyAdminQuery);
    else {
      try {
        admin = await prisma.platformAdmin.findUnique(adminQuery);
      } catch (error) {
        if (error.code !== "P2022") throw error;
        passwordChangedAtColumnAvailable = false;
        admin = await prisma.platformAdmin.findUnique(legacyAdminQuery);
      }
    }
    if (!admin || !admin.isActive || (admin.passwordChangedAt && decoded.iat * 1000 < admin.passwordChangedAt.getTime())) return res.status(401).json({ success: false, message: "Invalid or inactive platform administrator." });

    req.platformAdmin = admin;
    return next();
  } catch (error) {
    return next(error);
  }
};

module.exports = { protectPlatformAdmin, platformCookieOptions };
