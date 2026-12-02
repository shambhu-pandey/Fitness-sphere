
const express = require("express");

const {
  createMember,
  getMembers,
  getMemberById,
  updateMember,
  deactivateMember,
} = require("../controllers/memberController");

const { protect } = require("../middleware/authMiddleware");

const {
  resolveTenant,
  requireActiveGym,
  verifyUserTenant,
} = require("../middleware/tenantMiddleware");

const { requirePermission } = require("../middleware/permissionMiddleware");

const PERMISSIONS = require("../config/permissions");

const router = express.Router();

// Tenant and authentication protection
router.use(resolveTenant, requireActiveGym, protect, verifyUserTenant);

// Create member
router.post(
  "/",
  requirePermission(PERMISSIONS.MEMBERS_CREATE),
  createMember
);

// Get all members
router.get(
  "/",
  requirePermission(PERMISSIONS.MEMBERS_VIEW),
  getMembers
);

// Get member by ID
router.get(
  "/:id",
  requirePermission(PERMISSIONS.MEMBERS_VIEW),
  getMemberById
);

// Update member
router.patch(
  "/:id",
  requirePermission(PERMISSIONS.MEMBERS_UPDATE),
  updateMember
);

// Deactivate member (soft delete)
router.patch(
  "/:id/deactivate",
  requirePermission(PERMISSIONS.MEMBERS_DELETE),
  deactivateMember
);

module.exports = router;
