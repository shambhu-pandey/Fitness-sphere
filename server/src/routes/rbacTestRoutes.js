
const express = require("express");

const { protect } = require("../middleware/authMiddleware");
const { requirePermission } = require("../middleware/permissionMiddleware");

const {
  resolveTenant,
  requireActiveGym,
  verifyUserTenant,
} = require("../middleware/tenantMiddleware");

const PERMISSIONS = require("../config/permissions");

const router = express.Router();

// Test member viewing permission
router.get(
  "/members",
  resolveTenant,
  requireActiveGym,
  protect,
  verifyUserTenant,
  requirePermission(PERMISSIONS.MEMBERS_VIEW),
  (req, res) => {
    res.status(200).json({
      success: true,
      message: "You have permission to view gym members.",
      role: req.user.role,
    });
  }
);

// Test attendance marking permission
router.post(
  "/attendance",
  resolveTenant,
  requireActiveGym,
  protect,
  verifyUserTenant,
  requirePermission(PERMISSIONS.ATTENDANCE_MARK),
  (req, res) => {
    res.status(200).json({
      success: true,
      message: "You have permission to mark attendance.",
      role: req.user.role,
    });
  }
);


router.post(
  "/refund",
  resolveTenant,
  requireActiveGym,
  protect,
  verifyUserTenant,
  requirePermission(PERMISSIONS.PAYMENTS_REFUND),
  (req, res) => {
    res.json({
      success: true,
      message: "Refund permission granted.",
    });
  }
);


module.exports = router;
