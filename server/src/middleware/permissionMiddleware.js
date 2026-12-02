
const PERMISSIONS = require("../config/permissions");

const requirePermission = (...requiredPermissions) => {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        success: false,
        message: "Authentication required.",
      });
    }

    // Gym Owner has access to all gym-level permissions.
    if (req.user.role === "GYM_OWNER") {
      return next();
    }

    // Members cannot use staff permissions.
    if (req.user.role === "GYM_MEMBER") {
      return res.status(403).json({
        success: false,
        message: "Members cannot access this resource.",
      });
    }

    if (req.user.role !== "GYM_STAFF") {
      return res.status(403).json({
        success: false,
        message: "Access denied.",
      });
    }

    const userPermissions = req.user.permissions || [];

    const hasPermission = requiredPermissions.every(
      (permission) => userPermissions.includes(permission)
    );

    if (!hasPermission) {
      return res.status(403).json({
        success: false,
        message: "You do not have the required permission.",
      });
    }

    next();
  };
};

module.exports = { requirePermission };
